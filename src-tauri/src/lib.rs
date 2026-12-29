use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use tauri::{AppHandle, Manager};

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

// Android only allows running binaries from the app's own native library folder
#[cfg(target_os = "android")]
fn native_lib_dir() -> Option<PathBuf> {
    let maps = std::fs::read_to_string("/proc/self/maps").ok()?;
    let line = maps.lines().find(|l| l.ends_with("/libchess_insights_lib.so"))?;
    PathBuf::from(&line[line.find('/')?..]).parent().map(PathBuf::from)
}

fn stockfish_path(app: &AppHandle) -> PathBuf {
    if let Some(path) = std::env::var_os("STOCKFISH") {
        return path.into();
    }
    #[cfg(target_os = "android")]
    if let Some(dir) = native_lib_dir() {
        return dir.join("libstockfish.so");
    }
    let name = if cfg!(windows) { "stockfish.exe" } else { "stockfish" };
    app.path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("resources/stockfish").join(name))
        .filter(|path| path.is_file())
        .unwrap_or_else(|| name.into())
}

#[tauri::command(async)]
fn evaluate(app: AppHandle, fens: Vec<String>, nodes: u32) -> Result<Vec<i32>, String> {
    let mut command = Command::new(stockfish_path(&app));
    command.stdin(Stdio::piped()).stdout(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW, otherwise a console flashes up
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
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

#[tauri::command(async)]
fn save_export(app: AppHandle, data: String) -> Result<String, String> {
    let stamp = std::time::UNIX_EPOCH.elapsed().map_err(|e| e.to_string())?.as_secs();
    // Linux has no download folder unless xdg-user-dirs has set one up
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().home_dir().map(|home| home.join("Downloads")))
        .map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    let path = dir.join(format!("chess-insights-{stamp}.json"));
    std::fs::write(&path, data).map_err(|e| format!("could not write {}: {e}", path.display()))?;
    Ok(path.display().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![evaluate, save_export])
        .run(tauri::generate_context!())
        .expect("error while running Chess Insights");
}

#[cfg(test)]
mod tests {
    use super::white_score;

    #[test]
    fn reads_centipawns_from_whites_side() {
        let line = "info depth 12 seldepth 18 multipv 1 score cp 35 nodes 50000 pv e2e4";
        assert_eq!(white_score(line, false), Some(35));
        assert_eq!(white_score(line, true), Some(-35));
        assert_eq!(white_score("info depth 9 score cp -120 nodes 900", true), Some(120));
    }

    #[test]
    fn caps_mate_scores() {
        assert_eq!(white_score("info depth 20 score mate 3 pv d1h5", false), Some(10000));
        assert_eq!(white_score("info depth 20 score mate 3 pv d1h5", true), Some(-10000));
        assert_eq!(white_score("info depth 20 score mate -2 pv g8h8", false), Some(-10000));
        // "mate 0" means the side to move is already checkmated
        assert_eq!(white_score("info depth 0 score mate 0", false), Some(-10000));
        assert_eq!(white_score("info depth 0 score mate 0", true), Some(10000));
    }

    #[test]
    fn keeps_the_score_of_bound_lines() {
        assert_eq!(white_score("info depth 14 score cp 50 lowerbound nodes 1", false), Some(50));
    }

    #[test]
    fn ignores_lines_without_a_score() {
        assert_eq!(white_score("info depth 10 currmove e2e4 currmovenumber 1", false), None);
        assert_eq!(white_score("bestmove e2e4 ponder e7e5", false), None);
        assert_eq!(white_score("info score cp", false), None);
        assert_eq!(white_score("info score cp abc", false), None);
    }
}
