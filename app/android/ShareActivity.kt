package ar.nih.mnemostxt

// "Share to mnemostxt": saves what another app shares into the inbox folder
// of the notes folder (Preferences → Saving → Inbox; default <notes>/inbox),
// then closes.
//  - A web link (0.1.2) becomes <page title>.md: the title, the link, the text
//    selected on the page as a quote, and the day (Inbox.saveLink).
//  - Other text becomes <date>_<time>.md (e.g. 2026-11-07_14-03-09.md); a
//    shared subject becomes its first line as a heading.
//  - Files (one or many) are copied with their own names; a name already in
//    the inbox gets " (2)", " (3)"… instead of being overwritten.
// It needs no unlocking: it can only add files, never read them.
// Which links are taken, and the copying: Incoming.kt.

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import java.io.File

class ShareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // off the UI thread: a link's title is fetched from the web
    Thread {
      val message = try {
        val dir = Inbox.dir(this)
        val inbox = Inbox.inboxName(this)
        val saved = save(intent, dir)
        if (saved.isEmpty()) "Nothing to save" else if (saved.size == 1) "Saved to $inbox/${saved[0]}" else "Saved ${saved.size} files to $inbox"
      } catch (e: Exception) {
        if (e is IllegalStateException) e.message ?: "Not saved" else "Not saved: ${e.message}"
      }
      runOnUiThread {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        Widgets.updateAll(this)
        finish()
      }
    }.start()
  }

  /** Returns the names written. */
  private fun save(intent: Intent, dir: File): List<String> {
    val streams = streamsOf(intent)
    if (streams.isNotEmpty()) return streams.map { copy(it, dir) }
    val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: return emptyList()
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty()
    if (Inbox.isLink(text)) return listOf(Inbox.saveLink(this, text, subject).name)
    return listOf(Inbox.saveText(this, text, subject).name)
  }

  @Suppress("DEPRECATION") // the typed getParcelable… needs API 33; these work everywhere
  private fun streamsOf(intent: Intent): List<Uri> = when (intent.action) {
    Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
    Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
    else -> emptyList()
  }

  private fun copy(uri: Uri, dir: File): String {
    if (!Incoming.allowed(this, uri)) throw IllegalStateException("Not saved: only files shared by another app can be saved")
    val file = Inbox.unique(dir, Incoming.name(this, uri, "shared"))
    try { Incoming.copy(this, uri, file, Incoming.MAX_SAVE) } catch (e: IllegalStateException) { throw IllegalStateException("Not saved: ${e.message}") }
    return file.name
  }
}
