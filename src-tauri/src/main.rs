#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

fn white_score(line: &str, black_to_move: bool) -> Option<i32> {
    let mut words = line.split_whitespace().skip_while(|w| *w != "score").skip(1);
    let kind = words.next()?;
    let n: i32 = words.next()?.parse().ok()?;
    let score = match kind {
        "mate" if n > 0 => 10000,
        "mate" => -10000,
        _ => n,
    };
    Some(if black_to_move { -score } else { score })
}

#[tauri::command(async)]
fn evaluate(fens: Vec<String>, nodes: u32) -> Result<Vec<i32>, String> {
    let path = std::env::var("STOCKFISH").unwrap_or_else(|_| "stockfish".into());
    let mut child = Command::new(path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("could not start Stockfish: {e}"))?;
    let mut input = child.stdin.take().ok_or("no stdin")?;
    let mut lines = BufReader::new(child.stdout.take().ok_or("no stdout")?).lines();
    let mut scores = Vec::with_capacity(fens.len());
    for fen in &fens {
        writeln!(input, "position fen {fen}\ngo nodes {nodes}").map_err(|e| e.to_string())?;
        let black = fen.split_whitespace().nth(1) == Some("b");
        let mut score = 0;
        loop {
            let line = lines.next().ok_or("Stockfish stopped")?.map_err(|e| e.to_string())?;
            if line.starts_with("bestmove") {
                break;
            }
            score = white_score(&line, black).unwrap_or(score);
        }
        scores.push(score);
    }
    let _ = writeln!(input, "quit");
    let _ = child.wait();
    Ok(scores)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![evaluate])
        .run(tauri::generate_context!())
        .expect("error while running Chess Insights");
}
