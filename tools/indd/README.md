`src/wasm/indd.wasm` is compiled from this package. INDD reader: https://github.com/storytold/indd-utils (MIT or Apache-2.0; text in `LICENSE-indd-utils`), pinned to one revision in `Cargo.toml`.

    rustup target add wasm32-unknown-unknown
    cargo build --release --target wasm32-unknown-unknown
    cp target/wasm32-unknown-unknown/release/spread_indd.wasm ../../src/wasm/indd.wasm

To move to a newer version, change `rev`, build, then run `npm test` and the `e2e` tests again.
