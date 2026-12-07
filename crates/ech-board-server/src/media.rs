use std::collections::BTreeMap;
use std::path::Path;
use std::process::Output;
use std::time::Duration;

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::error::DomainError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MediaMeta {
    pub mime: String,
    pub size: u64,
    pub kind: MediaKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum MediaKind {
    Image {
        width: u32,
        height: u32,
    },
    Video {
        width: u32,
        height: u32,
        duration_ms: Option<u64>,
    },
    Audio {
        duration_ms: Option<u64>,
        title: Option<String>,
        artist: Option<String>,
    },
    Pdf,
}

pub struct PreparedMedia {
    pub meta: MediaMeta,
    pub thumbnail: Option<Bytes>,
}

#[derive(Deserialize)]
struct Probe {
    streams: Vec<ProbeStream>,
    format: ProbeFormat,
}

#[derive(Deserialize)]
struct ProbeStream {
    index: Option<u32>,
    codec_type: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    duration: Option<String>,
    disposition: Option<ProbeDisposition>,
    #[serde(default)]
    tags: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct ProbeDisposition {
    attached_pic: Option<u8>,
}

#[derive(Deserialize)]
struct ProbeFormat {
    duration: Option<String>,
    format_name: Option<String>,
    #[serde(default)]
    tags: BTreeMap<String, String>,
}

impl Probe {
    fn audio_cover(&self) -> Option<u32> {
        self.streams
            .iter()
            .filter(|stream| stream.disposition.as_ref().and_then(|d| d.attached_pic) == Some(1))
            .min_by_key(|stream| {
                !stream
                    .tags
                    .get("comment")
                    .is_some_and(|comment| comment.eq_ignore_ascii_case("Cover (front)"))
            })
            .and_then(|stream| stream.index)
    }

    fn audio_tag(&self, name: &str) -> Option<String> {
        std::iter::once(&self.format.tags)
            .chain(
                self.streams
                    .iter()
                    .filter(|stream| stream.codec_type.as_deref() == Some("audio"))
                    .map(|stream| &stream.tags),
            )
            .find_map(|tags| {
                let (_, value) = tags
                    .iter()
                    .find(|(key, _)| key.eq_ignore_ascii_case(name))?;
                let text: String = value
                    .trim()
                    .chars()
                    .take(512)
                    .map(|ch| if ch.is_control() { ' ' } else { ch })
                    .collect();
                let text = text.trim();
                (!text.is_empty()).then(|| text.to_owned())
            })
    }

    fn duration_ms(&self) -> Option<u64> {
        self.format
            .duration
            .iter()
            .chain(
                self.streams
                    .iter()
                    .filter_map(|stream| stream.duration.as_ref()),
            )
            .filter_map(|value| value.parse::<f64>().ok())
            .find(|value| value.is_finite() && *value >= 0.0)
            .map(|value| (value * 1000.0).round() as u64)
    }

    fn dimensions(&self) -> Result<(u32, u32), DomainError> {
        self.streams
            .iter()
            .find(|stream| stream.codec_type.as_deref() == Some("video"))
            .and_then(|stream| stream.width.zip(stream.height))
            .filter(|&(width, height)| width > 0 && height > 0)
            .ok_or_else(|| DomainError::BadRequest("media dimensions are missing".into()))
    }
}

pub async fn prepare(path: &Path, reaction: bool) -> Result<PreparedMedia, DomainError> {
    let mime = mime(&head(path).await?)?;
    if reaction && !mime.starts_with("image/") {
        return Err(DomainError::BadRequest("unsupported media format".into()));
    }
    let size = tokio::fs::metadata(path)
        .await
        .map_err(|error| DomainError::Store(error.to_string()))?
        .len();
    let prepared = |kind, thumbnail| PreparedMedia {
        meta: MediaMeta {
            mime: mime.into(),
            size,
            kind,
        },
        thumbnail,
    };
    if mime == "application/pdf" {
        return Ok(prepared(MediaKind::Pdf, None));
    }

    let audio = mime.starts_with("audio/");
    let probe = probe(path, audio).await?;
    let format = demuxer(&probe)?;
    if audio {
        let cover = if let Some(stream) = probe.audio_cover() {
            thumbnail(path, format, Some(stream))
                .await
                .inspect_err(|error| tracing::warn!(%error, "audio cover thumbnail failed"))
                .ok()
        } else {
            None
        };
        return Ok(prepared(
            MediaKind::Audio {
                duration_ms: probe.duration_ms(),
                title: probe.audio_tag("title"),
                artist: probe.audio_tag("artist"),
            },
            cover,
        ));
    }

    let (width, height) = probe.dimensions()?;
    let kind = if mime.starts_with("video/") {
        MediaKind::Video {
            width,
            height,
            duration_ms: probe.duration_ms(),
        }
    } else {
        MediaKind::Image { width, height }
    };
    Ok(prepared(kind, Some(thumbnail(path, format, None).await?)))
}

async fn head(path: &Path) -> Result<Vec<u8>, DomainError> {
    use tokio::io::AsyncReadExt;
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|error| DomainError::Store(error.to_string()))?;
    let mut buf = vec![0u8; 512];
    let mut filled = 0;
    while filled < buf.len() {
        let read = file
            .read(&mut buf[filled..])
            .await
            .map_err(|error| DomainError::Store(error.to_string()))?;
        if read == 0 {
            break;
        }
        filled += read;
    }
    buf.truncate(filled);
    Ok(buf)
}

async fn probe(path: &Path, audio: bool) -> Result<Probe, DomainError> {
    let entries = if audio {
        "stream=index,codec_type,width,height,duration:stream_disposition=attached_pic:format=duration,format_name:stream_tags=title,artist,comment:format_tags=title,artist"
    } else {
        "stream=codec_type,width,height,duration:format=duration,format_name"
    };
    let output = run(Command::new("ffprobe")
        .args(["-v", "error", "-show_entries", entries, "-of", "json"])
        .arg(path))
    .await?;
    serde_json::from_slice(&output.stdout)
        .map_err(|error| DomainError::BadRequest(format!("media metadata: {error}")))
}

async fn thumbnail(path: &Path, format: &str, stream: Option<u32>) -> Result<Bytes, DomainError> {
    let mut command = Command::new("ffmpeg");
    command
        .args([
            "-nostdin", "-v", "error", "-threads", "1", "-f", format, "-i",
        ])
        .arg(path);
    if let Some(stream) = stream {
        command.arg("-map").arg(format!("0:{stream}"));
    }
    let output = run(command.args([
        "-vf",
        "scale=w='min(220,iw)':h='min(220,ih)':force_original_aspect_ratio=decrease",
        "-frames:v",
        "1",
        "-an",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-threads",
        "1",
        "pipe:1",
    ]))
    .await?;
    if output.stdout.is_empty() {
        return Err(DomainError::BadRequest("empty thumbnail".into()));
    }
    Ok(Bytes::from(output.stdout))
}

async fn run(command: &mut Command) -> Result<Output, DomainError> {
    command.kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(30), command.output())
        .await
        .map_err(|_| DomainError::BadRequest("media processing timed out".into()))?
        .map_err(|error| DomainError::Store(format!("media processor: {error}")))?;
    if !output.status.success() {
        return Err(DomainError::BadRequest("invalid media".into()));
    }
    Ok(output)
}

fn mime(bytes: &[u8]) -> Result<&'static str, DomainError> {
    if bytes.first() == Some(&0xff)
        && bytes
            .get(1)
            .is_some_and(|b| b & 0xe0 == 0xe0 && (b >> 1) & 3 == 1 && (b >> 3) & 3 != 1)
    {
        return Ok("audio/mpeg");
    }
    match infer::get(bytes).map(|kind| kind.mime_type()) {
        Some(
            known @ ("image/jpeg" | "image/png" | "image/gif" | "image/webp" | "image/avif"
            | "video/mp4" | "video/quicktime" | "video/x-m4v" | "video/webm"
            | "video/x-matroska" | "audio/mpeg" | "audio/aac" | "audio/ogg"
            | "application/pdf"),
        ) => Ok(known),
        _ => Err(DomainError::BadRequest("unsupported media format".into())),
    }
}

pub fn extension(bytes: &[u8]) -> Option<&'static str> {
    Some(match mime(bytes).ok()? {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "video/mp4" => "mp4",
        "video/quicktime" => "mov",
        "video/x-m4v" => "m4v",
        "video/webm" => "webm",
        "video/x-matroska" => "mkv",
        "audio/mpeg" => "mp3",
        "audio/aac" => "aac",
        "audio/ogg" => "ogg",
        "application/pdf" => "pdf",
        _ => return None,
    })
}

fn demuxer(probe: &Probe) -> Result<&str, DomainError> {
    probe
        .format
        .format_name
        .as_deref()
        .and_then(|name| name.split(',').next())
        .ok_or_else(|| DomainError::BadRequest("invalid media".into()))
}
