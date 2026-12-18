use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::config::WeatherSpec;
use crate::widgets::{CachedGeoLocation, WidgetContext, WidgetError};

#[derive(Debug, Deserialize)]
struct GeocodeResponse {
    results: Option<Vec<GeocodeResult>>,
}

#[derive(Debug, Deserialize)]
struct GeocodeResult {
    name: String,
    country: Option<String>,
    latitude: f64,
    longitude: f64,
}

#[derive(Debug, Deserialize)]
struct ForecastResponse {
    current: CurrentWeather,
    hourly: HourlyWeather,
    daily: DailyWeather,
}

#[derive(Debug, Deserialize)]
struct CurrentWeather {
    time: String,
    temperature_2m: f64,
    apparent_temperature: f64,
    weather_code: u32,
    #[serde(default)]
    wind_speed_10m: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct HourlyWeather {
    temperature_2m: Vec<f64>,
    #[serde(default)]
    precipitation_probability: Vec<u32>,
    #[serde(default)]
    weather_code: Vec<u32>,
}

#[derive(Debug, Deserialize)]
struct DailyWeather {
    sunrise: Vec<String>,
    sunset: Vec<String>,
}

#[derive(Debug, Serialize)]
struct WeatherSlot {
    hour: u32,
    label: String,
    temp: i32,
    bar_height: f32,
    has_rain: bool,
    is_daylight: bool,
    is_sunrise: bool,
    is_sunset: bool,
    is_current: bool,
}

#[derive(Debug, Serialize)]
struct HourlyOutlookSlot {
    hour: u32,
    label: String,
    temp: i32,
    rain_prob: u32,
    weather_code: u32,
    is_day: bool,
    is_now: bool,
}

#[derive(Debug, Serialize)]
struct WeatherPayload {
    location: String,
    units: String,
    unit_symbol: String,
    current_temp: i32,
    feels_like: i32,
    condition: String,
    weather_code: u32,
    is_day: bool,
    wind_speed: Option<i32>,
    wind_unit: String,
    min_temp: i32,
    max_temp: i32,
    sunrise: String,
    sunset: String,
    rain_peak_prob: u32,
    rain_peak_label: Option<String>,
    next_hours: Vec<HourlyOutlookSlot>,
    slots: Vec<WeatherSlot>,
}

async fn geocode(location: &str, ctx: &WidgetContext) -> Result<CachedGeoLocation, WidgetError> {
    let cache_key = location.trim().to_ascii_lowercase();
    if let Some(cached) = ctx.get_cached_geocode(&cache_key).await {
        return Ok(cached);
    }

    let parts: Vec<&str> = location
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let query_name = parts.first().copied().unwrap_or(location);
    let country_hint = parts.get(1).map(|s| s.to_ascii_lowercase());

    let url = reqwest::Url::parse_with_params(
        "https://geocoding-api.open-meteo.com/v1/search",
        &[
            ("name", query_name),
            ("count", "8"),
            ("language", "en"),
            ("format", "json"),
        ],
    )
    .map_err(|e| WidgetError::Upstream(e.to_string()))?;

    let resp: GeocodeResponse = ctx
        .http
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let results = resp.results.unwrap_or_default();

    let resolved = if let Some(hint) = country_hint {
        if let Some(matched) = results.into_iter().find(|r| {
            r.country
                .as_deref()
                .map(|c| c.to_ascii_lowercase().contains(&hint))
                .unwrap_or(false)
        }) {
            matched
        } else {
            let full_url = reqwest::Url::parse_with_params(
                "https://geocoding-api.open-meteo.com/v1/search",
                &[
                    ("name", location),
                    ("count", "1"),
                    ("language", "en"),
                    ("format", "json"),
                ],
            )
            .map_err(|e| WidgetError::Upstream(e.to_string()))?;
            let full_resp: GeocodeResponse = ctx
                .http
                .get(full_url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            full_resp
                .results
                .and_then(|mut r| r.drain(..).next())
                .ok_or_else(|| WidgetError::Upstream(format!("Location not found: {location}")))?
        }
    } else {
        results
            .into_iter()
            .next()
            .ok_or_else(|| WidgetError::Upstream(format!("Location not found: {location}")))?
    };

    let geo = CachedGeoLocation {
        name: resolved.name,
        country: resolved.country,
        latitude: resolved.latitude,
        longitude: resolved.longitude,
    };
    ctx.set_cached_geocode(cache_key, geo.clone()).await;
    Ok(geo)
}

fn parse_iso_hour(iso: &str) -> u32 {
    iso.split('T')
        .nth(1)
        .and_then(|t| t.split(':').next())
        .and_then(|h| h.parse::<u32>().ok())
        .unwrap_or(12)
}

fn format_iso_clock(iso: &str, hour_format: &str) -> String {
    let Some(time_part) = iso.split('T').nth(1) else {
        return String::new();
    };
    let mut parts = time_part.split(':');
    let hour = parts.next().and_then(|h| h.parse::<u32>().ok()).unwrap_or(0) % 24;
    let min = parts.next().and_then(|m| m.parse::<u32>().ok()).unwrap_or(0) % 60;
    if hour_format == "24h" {
        return format!("{hour:02}:{min:02}");
    }
    let suffix = if hour < 12 { "am" } else { "pm" };
    let h12 = match hour % 12 {
        0 => 12,
        n => n,
    };
    format!("{h12}:{min:02}{suffix}")
}

fn format_hour_label(hour: u32, hour_format: &str) -> String {
    let h = hour % 24;
    if hour_format == "24h" {
        return format!("{h:02}:00");
    }
    match h {
        0 => "12am".to_string(),
        1..=11 => format!("{h}am"),
        12 => "12pm".to_string(),
        _ => format!("{}pm", h - 12),
    }
}

fn format_short_hour_label(hour: u32, hour_format: &str) -> String {
    let h = hour % 24;
    if hour_format == "24h" {
        return format!("{h:02}h");
    }
    match h {
        0 => "12a".to_string(),
        1..=11 => format!("{h}a"),
        12 => "12p".to_string(),
        _ => format!("{}p", h - 12),
    }
}

fn wmo_description(code: u32) -> &'static str {
    match code {
        0 => "Clear Sky",
        1 => "Mainly Clear",
        2 => "Partly Cloudy",
        3 => "Overcast",
        45 | 48 => "Fog",
        51 => "Light Drizzle",
        53 => "Drizzle",
        55 => "Dense Drizzle",
        56 | 57 => "Freezing Drizzle",
        61 => "Light Rain",
        63 => "Rain",
        65 => "Heavy Rain",
        66 | 67 => "Freezing Rain",
        71 => "Light Snow",
        73 => "Snow",
        75 => "Heavy Snow",
        77 => "Snow Grains",
        80 => "Light Showers",
        81 => "Showers",
        82 => "Heavy Showers",
        85 | 86 => "Snow Showers",
        95 => "Thunderstorm",
        96 | 99 => "Thunderstorm & Hail",
        _ => "Unknown",
    }
}

pub async fn fetch(spec: &WeatherSpec, ctx: &WidgetContext) -> Result<Value, WidgetError> {
    let geo = geocode(&spec.location, ctx).await?;
    let is_imperial = spec.units.eq_ignore_ascii_case("imperial");
    let temp_unit_param = if is_imperial { "fahrenheit" } else { "celsius" };
    let wind_unit_param = if is_imperial { "mph" } else { "kmh" };
    let wind_unit = if is_imperial { "mph" } else { "km/h" };
    let unit_symbol = if is_imperial { "°F" } else { "°C" };

    let lat = geo.latitude.to_string();
    let lon = geo.longitude.to_string();
    let url = reqwest::Url::parse_with_params(
        "https://api.open-meteo.com/v1/forecast",
        &[
            ("latitude", lat.as_str()),
            ("longitude", lon.as_str()),
            (
                "current",
                "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
            ),
            (
                "hourly",
                "temperature_2m,precipitation_probability,weather_code",
            ),
            ("daily", "sunrise,sunset"),
            ("temperature_unit", temp_unit_param),
            ("wind_speed_unit", wind_unit_param),
            ("timezone", "auto"),
            ("forecast_days", "2"),
        ],
    )
    .map_err(|e| WidgetError::Upstream(e.to_string()))?;

    let forecast: ForecastResponse = ctx
        .http
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let current_hour = parse_iso_hour(&forecast.current.time);
    let sunrise_raw = forecast.daily.sunrise.first().map(String::as_str).unwrap_or("");
    let sunset_raw = forecast.daily.sunset.first().map(String::as_str).unwrap_or("");
    let sunrise_hour = if sunrise_raw.is_empty() {
        7
    } else {
        parse_iso_hour(sunrise_raw)
    };
    let sunset_hour = if sunset_raw.is_empty() {
        18
    } else {
        parse_iso_hour(sunset_raw)
    };
    let sunrise = format_iso_clock(sunrise_raw, &spec.hour_format);
    let sunset = format_iso_clock(sunset_raw, &spec.hour_format);
    let is_day = current_hour >= sunrise_hour && current_hour < sunset_hour;

    // Peak rain chance over the next 24 hours from current hour
    let mut rain_peak_prob: u32 = 0;
    let mut rain_peak_hour: Option<u32> = None;
    let start_idx = (current_hour as usize).min(23);
    let end_idx = (start_idx + 24).min(forecast.hourly.precipitation_probability.len());
    for idx in start_idx..end_idx {
        let prob = forecast.hourly.precipitation_probability[idx];
        if prob > rain_peak_prob {
            rain_peak_prob = prob;
            rain_peak_hour = Some((idx % 24) as u32);
        }
    }
    let rain_peak_label = if rain_peak_prob > 0 {
        rain_peak_hour.map(|h| format_hour_label(h, &spec.hour_format))
    } else {
        None
    };

    let slot_hours: [u32; 12] = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24];
    let nearest_slot_hour = {
        let rounded = ((current_hour + 1) / 2) * 2;
        rounded.clamp(2, 24)
    };

    let mut raw_temps = Vec::with_capacity(12);
    let mut min_temp = i32::MAX;
    let mut max_temp = i32::MIN;

    for &h in &slot_hours {
        let temp = forecast
            .hourly
            .temperature_2m
            .get(h as usize)
            .copied()
            .unwrap_or(forecast.current.temperature_2m)
            .round() as i32;
        min_temp = min_temp.min(temp);
        max_temp = max_temp.max(temp);
        raw_temps.push(temp);
    }

    let temp_span = (max_temp - min_temp) as f32;
    let mut slots = Vec::with_capacity(12);
    let mut first_daylight_idx: Option<usize> = None;
    let mut last_daylight_idx: Option<usize> = None;

    for (idx, (&h, temp)) in slot_hours.iter().zip(raw_temps.into_iter()).enumerate() {
        let is_daylight = h > sunrise_hour && h <= sunset_hour;
        if is_daylight {
            if first_daylight_idx.is_none() {
                first_daylight_idx = Some(idx);
            }
            last_daylight_idx = Some(idx);
        }

        let bar_height = if temp_span <= 0.0 {
            0.5
        } else {
            ((temp - min_temp) as f32 / temp_span).clamp(0.0, 1.0)
        };

        let precip_prob = forecast
            .hourly
            .precipitation_probability
            .get(h as usize)
            .copied()
            .unwrap_or(0);

        slots.push(WeatherSlot {
            hour: h % 24,
            label: format_hour_label(h, &spec.hour_format),
            temp,
            bar_height: (bar_height * 100.0).round() / 100.0,
            has_rain: precip_prob >= 50,
            is_daylight,
            is_sunrise: false,
            is_sunset: false,
            is_current: h == nearest_slot_hour,
        });
    }

    if let Some(i) = first_daylight_idx {
        slots[i].is_sunrise = true;
    }
    if let Some(i) = last_daylight_idx {
        slots[i].is_sunset = true;
    }

    let display_location = if !spec.location.is_empty() {
        spec.location.clone()
    } else if let Some(country) = geo.country {
        format!("{}, {country}", geo.name)
    } else {
        geo.name
    };

    let current_temp = forecast.current.temperature_2m.round() as i32;
    let wind_speed = forecast.current.wind_speed_10m.map(|v| v.round() as i32);
    min_temp = min_temp.min(current_temp);
    max_temp = max_temp.max(current_temp);

    // 4-step micro hourly outlook: Now, +3h, +6h, +9h
    let mut next_hours = Vec::with_capacity(4);
    for (step_idx, offset) in [0usize, 3, 6, 9].into_iter().enumerate() {
        let idx = start_idx + offset;
        let h = ((current_hour + offset as u32) % 24) as u32;
        let is_now = step_idx == 0;
        let temp = if is_now {
            current_temp
        } else {
            forecast
                .hourly
                .temperature_2m
                .get(idx)
                .copied()
                .unwrap_or(forecast.current.temperature_2m)
                .round() as i32
        };
        let rain_prob = forecast
            .hourly
            .precipitation_probability
            .get(idx)
            .copied()
            .unwrap_or(0);
        let weather_code = if is_now {
            forecast.current.weather_code
        } else {
            forecast
                .hourly
                .weather_code
                .get(idx)
                .copied()
                .unwrap_or(forecast.current.weather_code)
        };
        let slot_is_day = h >= sunrise_hour && h < sunset_hour;
        next_hours.push(HourlyOutlookSlot {
            hour: h,
            label: if is_now {
                "Now".to_string()
            } else {
                format_short_hour_label(h, &spec.hour_format)
            },
            temp,
            rain_prob,
            weather_code,
            is_day: slot_is_day,
            is_now,
        });
    }

    let payload = WeatherPayload {
        location: display_location,
        units: spec.units.clone(),
        unit_symbol: unit_symbol.to_string(),
        current_temp,
        feels_like: forecast.current.apparent_temperature.round() as i32,
        condition: wmo_description(forecast.current.weather_code).to_string(),
        weather_code: forecast.current.weather_code,
        is_day,
        wind_speed,
        wind_unit: wind_unit.to_string(),
        min_temp,
        max_temp,
        sunrise,
        sunset,
        rain_peak_prob,
        rain_peak_label,
        next_hours,
        slots,
    };

    serde_json::to_value(payload).map_err(|e| WidgetError::Upstream(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_hour_labels_format_24h_and_12h() {
        assert_eq!(format_short_hour_label(0, "24h"), "00h");
        assert_eq!(format_short_hour_label(9, "24h"), "09h");
        assert_eq!(format_short_hour_label(21, "24h"), "21h");
        assert_eq!(format_short_hour_label(0, "12h"), "12a");
        assert_eq!(format_short_hour_label(9, "12h"), "9a");
        assert_eq!(format_short_hour_label(12, "12h"), "12p");
        assert_eq!(format_short_hour_label(21, "12h"), "9p");
    }
}
