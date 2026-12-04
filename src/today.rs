//! Drive on the start page (core's Today): the files the person opened or
//! changed lately, newest first. Documents are the docs app's to show.

use ortus_core::instance::Instance;
use ortus_core::today::{Item, Today};

/// Spreadsheets, by their media type.
fn sheet(mime: &str) -> bool {
    mime.contains("spreadsheet") || mime == "text/csv" || mime.contains("ms-excel")
}

pub async fn today(instance: &Instance, user: &str, _now: i64) -> Result<Today, String> {
    let rows = instance
        .store
        .query(
            "SELECT i.id, i.name, i.mime, r.at FROM drive_items i JOIN drive_recent r ON r.item_id = i.id AND r.user_id = $1 WHERE i.trashed_at IS NULL AND i.kind = 'file' AND i.mime <> 'application/vnd.ortus.doc' ORDER BY r.at DESC LIMIT 4",
            &[user.into()],
        )
        .await
        .map_err(|e| e.to_string())?;
    Ok(Today {
        recent: rows
            .iter()
            .map(|r| {
                let id = r.text(0).unwrap_or_default();
                Item {
                    kind: if sheet(r.text(2).unwrap_or_default()) {
                        "sheet"
                    } else {
                        "file"
                    }
                    .into(),
                    title: r.text(1).unwrap_or_default().to_string(),
                    detail: String::new(),
                    at: r.int(3).unwrap_or(0),
                    due: None,
                    path: format!("/drive?file={id}"),
                    count: None,
                }
            })
            .collect(),
        ..Today::default()
    })
}
