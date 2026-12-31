# chess insights

Desktop app that imports your Lichess and Chess.com games and breaks them down like Lichess Insights.

![Win, draw and loss by opening, with sample games](docs/screenshot.png)

Release builds bundle Stockfish. From source, run `python3 scripts/fetch_stockfish.py` or have Stockfish on PATH. `STOCKFISH` overrides both.

Blurs are skipped. The game exports don't include them.

```sh
npm test
cargo tauri dev
```

Built from [maia-puzzles](https://github.com/outusuke/maia-puzzles). [GPL-3.0](LICENSE).
