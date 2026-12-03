use std::net::SocketAddr;
use std::path::{Path, PathBuf};

use curve25519_dalek::scalar::Scalar;
use serde::Deserialize;

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("config io: {0}")]
    Io(#[from] std::io::Error),
    #[error("config parse: {0}")]
    Parse(#[from] serde_json::Error),
    #[error("key must be 32 bytes of hex")]
    Key,
    #[error("content concurrency must be positive")]
    Concurrency,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub listen: SocketAddr,
    pub admin: SocketAddr,
    pub db: String,
    pub key: String,
    pub program: PathBuf,
    pub content: ContentConfig,
    pub geo: GeoConfig,
    pub tripcode: TripcodeConfig,
    pub art: ArtConfig,
    pub ai: AiConfig,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AiConfig {
    pub url: String,
    pub api_key: String,
    pub model: String,
    pub max_tokens: u32,
    pub max_context_tokens: usize,
    pub max_images: usize,
    pub reasoning: AiReasoning,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiReasoning {
    None,
    Low,
    Medium,
    High,
    Max,
}

impl AiReasoning {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Max => "max",
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(tag = "provider", rename_all = "snake_case", deny_unknown_fields)]
pub enum ArtConfig {
    Cloudflare {
        account_id: String,
        api_token: String,
        context_tokens: usize,
    },
    Runcrate {
        api_key: String,
        model: String,
        quality: ArtQuality,
        context_tokens: usize,
    },
    Openai {
        api_key: String,
        model: String,
        quality: ArtQuality,
        size: String,
        max_images: usize,
        context_tokens: usize,
    },
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtQuality {
    Low,
    Medium,
    High,
}

impl ArtQuality {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GeoConfig {
    pub object: String,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TripcodeConfig {
    pub secret: String,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ContentConfig {
    pub storage: StorageConfig,
    pub cache_bytes: u64,
    pub concurrency: usize,
    pub processing_concurrency: usize,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum StorageConfig {
    Local {
        path: PathBuf,
    },
    S3 {
        endpoint: String,
        region: String,
        bucket: String,
        access_key_id: String,
        secret_access_key: String,
    },
}

impl Config {
    pub fn load(path: &Path) -> Result<Self, ConfigError> {
        let config: Self = serde_json::from_slice(&std::fs::read(path)?)?;
        if config.content.concurrency == 0 || config.content.processing_concurrency == 0 {
            return Err(ConfigError::Concurrency);
        }
        Ok(config)
    }

    pub fn key(&self) -> Result<Scalar, ConfigError> {
        let bytes = hex::decode(&self.key).map_err(|_| ConfigError::Key)?;
        let bytes: [u8; 32] = bytes.try_into().map_err(|_| ConfigError::Key)?;
        Ok(Scalar::from_bytes_mod_order(bytes))
    }
}
