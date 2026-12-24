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
    #[error("content.processing_concurrency must be positive")]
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
    pub generation: Option<GenerationConfig>,
    pub submit_gate: bool,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GenerationConfig {
    pub url: String,
    pub token: String,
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
    pub storage_gateway: String,
    pub cache_bytes: u64,
    pub processing_concurrency: usize,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct S3Config {
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub access_key_id: String,
    pub secret_access_key: String,
}

impl S3Config {
    pub fn load(path: &Path) -> Result<Self, ConfigError> {
        Ok(serde_json::from_slice(&std::fs::read(path)?)?)
    }
}

impl Config {
    pub fn load(path: &Path) -> Result<Self, ConfigError> {
        let config: Self = serde_json::from_slice(&std::fs::read(path)?)?;
        if config.content.processing_concurrency == 0 {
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
