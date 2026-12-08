use chrono::DateTime;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::task::JoinSet;

use crate::config::ReleasesSpec;
use crate::widgets::{WidgetContext, WidgetError};

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    name: Option<String>,
    html_url: String,
    published_at: Option<String>,
    created_at: Option<String>,
    prerelease: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
struct ReleaseItem {
    repo: String,
    tag: String,
    name: String,
    url: String,
    published_at: Option<i64>,
    prerelease: bool,
}

#[derive(Debug, Serialize)]
struct ReleasesPayload {
    releases: Vec<ReleaseItem>,
    errors: Vec<String>,
}

fn format_release_tag(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed
        .chars()
        .next()
        .map(|c| c.is_ascii_digit())
        .unwrap_or(false)
    {
        format!("v{trimmed}")
    } else {
        trimmed.to_string()
    }
}

async fn fetch_via_atom(repo: &str, http: &reqwest::Client) -> Result<ReleaseItem, String> {
    let url = format!("https://github.com/{repo}/releases.atom");
    let bytes = http
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("{repo}: {e}"))?
        .error_for_status()
        .map_err(|e| format!("{repo}: {e}"))?
        .bytes()
        .await
        .map_err(|e| format!("{repo}: {e}"))?;

    let feed = feed_rs::parser::parse(&bytes[..])
        .map_err(|e| format!("{repo}: invalid atom feed ({e})"))?;

    let entry = feed
        .entries
        .into_iter()
        .next()
        .ok_or_else(|| format!("{repo}: no releases found"))?;

    let link = entry
        .links
        .into_iter()
        .map(|l| l.href)
        .next()
        .unwrap_or_else(|| format!("https://github.com/{repo}/releases"));

    let tag_from_url = link
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let title = entry
        .title
        .map(|t| t.content.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| tag_from_url.clone().unwrap_or_else(|| "release".to_string()));

    let tag = format_release_tag(&tag_from_url.unwrap_or_else(|| title.clone()));
    let published_at = entry.updated.or(entry.published).map(|d| d.timestamp());

    Ok(ReleaseItem {
        repo: repo.to_string(),
        tag,
        name: title,
        url: link,
        published_at,
        prerelease: false,
    })
}

async fn fetch_single_repo(
    repo: String,
    token: Option<String>,
    http: reqwest::Client,
) -> Result<ReleaseItem, String> {
    let clean_repo = repo
        .trim()
        .trim_start_matches("github:")
        .trim_matches('/')
        .to_string();

    let api_url = format!("https://api.github.com/repos/{clean_repo}/releases/latest");
    let mut req = http
        .get(&api_url)
        .header("Accept", "application/vnd.github+json");
    if let Some(ref t) = token {
        if !t.is_empty() {
            req = req.bearer_auth(t);
        }
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let gh: GithubRelease = resp
                .json()
                .await
                .map_err(|e| format!("{clean_repo}: {e}"))?;
            let ts = gh
                .published_at
                .as_deref()
                .or(gh.created_at.as_deref())
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.timestamp());

            Ok(ReleaseItem {
                repo: clean_repo,
                name: gh
                    .name
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| gh.tag_name.clone()),
                tag: format_release_tag(&gh.tag_name),
                url: gh.html_url,
                published_at: ts,
                prerelease: gh.prerelease.unwrap_or(false),
            })
        }
        _ => {
            // Fallback to public Atom feed (no API rate limit!)
            fetch_via_atom(&clean_repo, &http).await
        }
    }
}

pub async fn fetch(spec: &ReleasesSpec, ctx: &WidgetContext) -> Result<Value, WidgetError> {
    let token = spec
        .token
        .clone()
        .or_else(|| std::env::var("GITHUB_TOKEN").ok());

    let mut set = JoinSet::new();
    for repo in spec.repositories.iter().cloned() {
        let http = ctx.http.clone();
        let tok = token.clone();
        set.spawn(async move { fetch_single_repo(repo, tok, http).await });
    }

    let mut releases = Vec::new();
    let mut errors = Vec::new();

    while let Some(res) = set.join_next().await {
        match res {
            Ok(Ok(item)) => releases.push(item),
            Ok(Err(err)) => errors.push(err),
            Err(join_err) => errors.push(format!("task error: {join_err}")),
        }
    }

    if releases.is_empty() && !errors.is_empty() {
        return Err(WidgetError::Upstream(errors.join("; ")));
    }

    releases.sort_by(|a, b| {
        b.published_at
            .unwrap_or(0)
            .cmp(&a.published_at.unwrap_or(0))
            .then_with(|| a.repo.cmp(&b.repo))
    });
    releases.truncate(spec.limit);

    let payload = ReleasesPayload { releases, errors };
    serde_json::to_value(payload).map_err(|e| WidgetError::Upstream(e.to_string()))
}
