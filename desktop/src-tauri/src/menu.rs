// The macOS menu bar.
//
// Each FLUX item sends its id to the interface (event "flux-menu"), which runs the same function
// FLUX Command, the toolbar and the shortcuts run; the ids are FLUX Command's own. The interface
// reports which items apply at the moment (`menu_state`), so no item is enabled when it would do
// nothing. frontend/src/nativeMenu.ts lists the same ids, and a test keeps the two in step.
//
// Windows and Linux keep the in-window shortcuts and get no menu bar: there it would sit inside
// the window, above the toolbar.

use std::collections::HashMap;

use tauri::menu::MenuEvent;
use tauri::{AppHandle, Emitter, Manager, Wry};

pub const EVENT: &str = "flux-menu";

/// The menu items the interface controls, by id. Empty where there is no menu bar.
#[derive(Default)]
pub struct MenuItems {
    plain: HashMap<String, tauri::menu::MenuItem<Wry>>,
    checks: HashMap<String, tauri::menu::CheckMenuItem<Wry>>,
}

impl MenuItems {
    fn knows(&self, id: &str) -> bool {
        self.plain.contains_key(id) || self.checks.contains_key(id)
    }
}

/// Enables, disables, checks and unchecks items. Ids the menu does not have are ignored.
#[tauri::command]
pub fn menu_state(
    items: tauri::State<MenuItems>,
    enabled: HashMap<String, bool>,
    checked: HashMap<String, bool>,
) -> Result<(), String> {
    let fail = |e: tauri::Error| e.to_string();
    for (id, item) in &items.plain {
        if let Some(on) = enabled.get(id) {
            item.set_enabled(*on).map_err(fail)?;
        }
    }
    for (id, item) in &items.checks {
        if let Some(on) = enabled.get(id) {
            item.set_enabled(*on).map_err(fail)?;
        }
        if let Some(on) = checked.get(id) {
            item.set_checked(*on).map_err(fail)?;
        }
    }
    Ok(())
}

const REPOSITORY: &str = "https://github.com/0xakikp/flux";

/// About › Source on GitHub. The window opens no new windows, so the link asks for this.
#[tauri::command]
pub fn open_repository() {
    open_url(REPOSITORY);
}
const ISSUES: &str = "https://github.com/0xakikp/flux/issues";

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    match id {
        // The person chose these, so opening the browser is the request itself.
        "help-repository" => open_url(REPOSITORY),
        "help-issues" => open_url(ISSUES),
        _ => {
            let items = app.state::<MenuItems>();
            if !items.knows(id) {
                return;
            }
            // AppKit flips a check item when it is chosen. Undo that: the interface decides,
            // and its next menu_state sets the mark.
            if let Some(item) = items.checks.get(id) {
                if let Ok(checked) = item.is_checked() {
                    let _ = item.set_checked(!checked);
                }
            }
            let _ = app.emit_to("main", EVENT, id);
        }
    }
}

fn open_url(url: &'static str) {
    #[cfg(target_os = "macos")]
    if let Ok(mut child) = std::process::Command::new("open").arg(url).spawn() {
        std::thread::spawn(move || child.wait());
    }
    #[cfg(not(target_os = "macos"))]
    let _ = url;
}

#[cfg(target_os = "macos")]
pub fn build(app: &AppHandle) -> tauri::Result<(tauri::menu::Menu<Wry>, MenuItems)> {
    use tauri::menu::{
        CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder,
    };

    let mut items = MenuItems::default();
    let mut item = |id: &str, text: &str, accelerator: Option<&str>| {
        // Off until the interface reports what applies (menu_state): before it is ready, or when
        // the engine failed to start, an item would do nothing.
        let mut builder = MenuItemBuilder::with_id(id, text).enabled(false);
        if let Some(keys) = accelerator {
            builder = builder.accelerator(keys);
        }
        let built = builder.build(app)?;
        items.plain.insert(id.to_string(), built.clone());
        tauri::Result::Ok(built)
    };
    let about = item("about", "About FLUX", None)?;
    let settings = item("settings", "Settings…", Some("CmdOrCtrl+,"))?;
    let extension = item("extension", "Browser Extension…", None)?;
    let new = item("new", "New Download…", Some("CmdOrCtrl+N"))?;
    let open = item("open", "Open", Some("CmdOrCtrl+O"))?;
    let reveal = item("reveal", "Show in Finder", Some("Alt+CmdOrCtrl+R"))?;
    let select_all = item("select-all", "Select All", Some("CmdOrCtrl+A"))?;
    let find = item("search", "Find", Some("CmdOrCtrl+F"))?;
    let command = item("command", "FLUX Command…", Some("CmdOrCtrl+K"))?;
    let layout = item("layout", "Appearance and Layout…", None)?;
    let pause_all = item("pause-all", "Pause All", None)?;
    let resume_all = item("resume-all", "Resume All", None)?;
    let retry = item("retry-failed", "Retry Failed", None)?;
    let select = item("select", "Select Transfers", None)?;

    let mut check = |id: &str, text: &str, accelerator: Option<&str>| {
        let mut builder = CheckMenuItemBuilder::with_id(id, text).enabled(false);
        if let Some(keys) = accelerator {
            builder = builder.accelerator(keys);
        }
        let built = builder.build(app)?;
        items.checks.insert(id.to_string(), built.clone());
        tauri::Result::Ok(built)
    };
    let downloads = check("go-downloads", "Downloads", Some("CmdOrCtrl+1"))?;
    let studio = check("go-studio", "Media Studio", Some("CmdOrCtrl+2"))?;
    let flow = check("presentation-flow", "as Flow", None)?;
    let table = check("presentation-table", "as Table", None)?;
    let graphs = check("graphs", "Speed Graphs", None)?;
    let pane = check("pane", "Inspector", None)?;
    let themes = [
        check("theme-system", "System", None)?,
        check("theme-obsidian", "Obsidian", None)?,
        check("theme-graphite", "Graphite", None)?,
        check("theme-light", "Light", None)?,
    ];
    let densities = [
        check("density-compact", "Compact", None)?,
        check("density-balanced", "Balanced", None)?,
        check("density-relaxed", "Relaxed", None)?,
    ];
    let app_menu = SubmenuBuilder::new(app, "FLUX")
        .item(&about)
        .separator()
        .item(&settings)
        .item(&extension)
        .separator()
        .services()
        .separator()
        .hide_with_text("Hide FLUX")
        .hide_others()
        .show_all()
        .separator()
        .quit_with_text("Quit FLUX")
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&new)
        .separator()
        .item(&open)
        .item(&reveal)
        .separator()
        .close_window()
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .item(&select_all)
        .separator()
        .item(&find)
        .build()?;
    let theme = themes
        .iter()
        .fold(SubmenuBuilder::new(app, "Theme"), |menu, entry| {
            menu.item(entry)
        })
        .build()?;
    let density = densities
        .iter()
        .fold(SubmenuBuilder::new(app, "Density"), |menu, entry| {
            menu.item(entry)
        })
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&downloads)
        .item(&studio)
        .separator()
        .item(&flow)
        .item(&table)
        .separator()
        .item(&command)
        .separator()
        .item(&graphs)
        .item(&pane)
        .separator()
        .item(&theme)
        .item(&density)
        .item(&layout)
        .separator()
        .fullscreen()
        .build()?;
    let transfers = SubmenuBuilder::new(app, "Transfers")
        .item(&pause_all)
        .item(&resume_all)
        .item(&retry)
        .separator()
        .item(&select)
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .item(&PredefinedMenuItem::maximize(app, Some("Zoom"))?)
        .separator()
        .bring_all_to_front()
        .build()?;
    let help = SubmenuBuilder::new(app, "Help")
        .text("help-repository", "FLUX on GitHub")
        .text("help-issues", "Report an Issue")
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &file, &edit, &view, &transfers, &window, &help])
        .build()?;
    window.set_as_windows_menu_for_nsapp()?;
    help.set_as_help_menu_for_nsapp()?;
    Ok((menu, items))
}
