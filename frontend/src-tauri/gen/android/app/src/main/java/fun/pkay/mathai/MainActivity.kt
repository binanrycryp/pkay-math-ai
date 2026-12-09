package `fun`.pkay.mathai

import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // The manifest starts the activity on the splash theme; swap to the app theme
    // before the WebView is created so the first real frame is already on-brand.
    setTheme(R.style.Theme_pkay_math_ai)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  /**
   * From Android 15 the platform keeps the app edge-to-edge and stops resizing the
   * window when the keyboard opens, so `adjustResize` alone no longer keeps the
   * composer visible. The IME inset is turned into bottom padding on the content frame
   * instead: the web layout loses exactly the height the keyboard covers, which is
   * what the docked composer needs to stay above it.
   */
  override fun onWebViewCreate(webView: WebView) {
    // Padding has to go on a plain container, not on a WebView: a WebView sizes its
    // viewport from its own height and ignores padding, so padding the webview (or a
    // nested one) is a no-op. The content frame wraps the whole Tauri view tree.
    val container: View = findViewById(android.R.id.content) ?: return
    ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      if (view.paddingBottom != ime) {
        view.setPadding(view.paddingLeft, view.paddingTop, view.paddingRight, ime)
      }
      insets
    }
    ViewCompat.requestApplyInsets(container)
  }
}
