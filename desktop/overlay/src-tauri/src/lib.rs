use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_window_state::StateFlags;

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// 直接允许浮窗自己的页面使用麦克风，不弹 WebView2 的询问；以前点过「阻止」的也会改回来。
/// 太旧的 WebView2 没有这个接口，仍然会询问。
#[cfg(windows)]
fn allow_microphone(webview: &tauri::Webview, url: &tauri::Url) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Profile4, ICoreWebView2_13, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::SetPermissionStateCompletedHandler;
    use windows_core::{Interface, HSTRING};

    let origin = HSTRING::from(url.origin().ascii_serialization());
    let _ = webview.with_webview(move |platform| {
        let allow = || -> windows_core::Result<()> {
            unsafe {
                platform
                    .controller()
                    .CoreWebView2()?
                    .cast::<ICoreWebView2_13>()?
                    .Profile()?
                    .cast::<ICoreWebView2Profile4>()?
                    .SetPermissionState(
                        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                        &origin,
                        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                        &SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(()))),
                    )
            }
        };
        let _ = allow();
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 必须最先注册：再次启动（例如点击导入链接）时把链接转交给已运行的实例
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_websocket::init())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE)
                .build(),
        )
        .on_page_load(|webview, payload| {
            #[cfg(windows)]
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                allow_microphone(webview, payload.url());
            }
        })
        .setup(|app| {
            // 便携版没有安装程序，启动时在当前用户下注册 craftwyrd-overlay:// 协议
            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
            }

            let show = MenuItem::with_id(app, "show", "显示浮窗", true, None::<&str>)?;
            let lock = MenuItem::with_id(app, "lock", "锁定 / 解锁浮窗", true, None::<&str>)?;
            let hide = MenuItem::with_id(app, "hide", "隐藏浮窗", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&show, &lock, &hide, &separator, &quit])?;

            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("弹幕助手")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "lock" => {
                        show_main(app);
                        let _ = app.emit("tray-toggle-lock", ());
                    }
                    "hide" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        // 关闭窗口只是隐藏到托盘，从托盘菜单退出
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("弹幕助手启动失败");
}
