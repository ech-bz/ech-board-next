FROM docker.io/lukemathwalker/cargo-chef:0.1.77-rust-1.94.1-slim-bookworm AS chef
WORKDIR /src

FROM chef AS planner
COPY . .
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS source
COPY --from=planner /src/recipe.json recipe.json
RUN cargo chef cook --locked --release --recipe-path recipe.json -p ech-board-server
COPY . .

FROM source AS generation-build
RUN cargo build --locked --release -p ech-board-server --bin ech-board-generation

FROM source AS server-build
RUN cargo build --locked --release -p ech-board-server --bin ech-board-server

FROM docker.io/library/debian:forky-slim AS generation
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=generation-build /src/target/release/ech-board-generation /usr/local/bin/ech-board-generation
USER 65532:65532
ENV RUST_LOG=info
EXPOSE 8083
ENTRYPOINT ["/usr/local/bin/ech-board-generation"]
CMD ["--config", "/etc/ech-board/generation.json"]

FROM docker.io/library/debian:forky-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY --from=server-build /src/target/release/ech-board-server /usr/local/bin/ech-board-server
COPY artifacts/forum.wasm /usr/local/share/ech-board/forum.wasm
USER 65532:65532
ENV RUST_LOG=info
EXPOSE 8081
ENTRYPOINT ["/usr/local/bin/ech-board-server"]
CMD ["--config", "/etc/ech-board/config.json"]
