# Build the Rust API as a small, self-contained production binary.
FROM rust:1.94.0-bookworm AS builder
WORKDIR /workspace

COPY server/Cargo.toml server/Cargo.toml
COPY server/src/ server/src/
COPY server/migrations/ server/migrations/
COPY server/locales/ server/locales/
COPY scripts/seed/quizzes.json scripts/seed/quizzes.json

ENV CARGO_TARGET_DIR=/workspace/target
RUN cargo build --release --manifest-path server/Cargo.toml

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libgcc-s1 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /workspace/target/release/quizblast-server /usr/local/bin/quizblast-server

ENV BIND_ADDR=0.0.0.0:7860 \
    NODE_ENV=production \
    RUST_LOG=info

EXPOSE 7860
CMD ["/usr/local/bin/quizblast-server"]
