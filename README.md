# chess insights

Desktop app that imports your Lichess and Chess.com games and breaks them down like Lichess Insights.

Release builds bundle Stockfish. From source, run `python3 scripts/fetch_stockfish.py` or have Stockfish on PATH; `STOCKFISH` overrides both. Blurs are skipped because the game exports don't include them.

```sh
npm test
cargo tauri dev
```

## release

Run the **Release** workflow with the new version number. Android needs the `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and (if different) `ANDROID_KEY_PASSWORD` secrets.

Built from [maia-puzzles](https://github.com/outusuke/maia-puzzles). [GPL-3.0](LICENSE).
