package `fun`.pkay.mathai

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper

/** Native share sheet (ACTION_SEND) for answers, conversations and the app link. */
object ShareBridge {
    @JvmStatic
    fun shareText(context: Context, text: String, chooserTitle: String): Boolean {
        if (text.isBlank()) return false
        return try {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
                putExtra(Intent.EXTRA_SUBJECT, chooserTitle)
            }
            val chooser = Intent.createChooser(send, chooserTitle).apply {
                // Started from a non-activity thread, so it needs its own task.
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            Handler(Looper.getMainLooper()).post {
                context.startActivity(chooser)
            }
            true
        } catch (_: Exception) {
            false
        }
    }
}
