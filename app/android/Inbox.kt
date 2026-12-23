package ar.nih.mnemostxt

// Shared by "Share to mnemostxt" (ShareActivity), the Quick capture widget
// (CaptureActivity) and the widgets: where the notes folder is, and how a new
// note lands in the inbox. The page tells MainActivity these settings
// (MnemostxtAndroid.configure); they are kept in SharedPreferences "mnemostxt".

import android.content.Context
import android.net.Uri
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object Inbox {
  fun prefs(ctx: Context) = ctx.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE)

  /** The notes folder, or null before the app was opened once. */
  fun notesDir(ctx: Context): File? = prefs(ctx).getString("notesDir", null)?.let { File(it) }?.takeIf { it.isDirectory }

  /** The app folder inside the notes folder (settings, trash, scratch, state). */
  fun appDir(ctx: Context): File? = notesDir(ctx)?.let { File(it, prefs(ctx).getString("appDir", "logs/mnemostxt") ?: "logs/mnemostxt") }

  /** <notes>/<inbox>, created when missing. Throws with a readable message. */
  fun dir(ctx: Context): File {
    val notes = notesDir(ctx) ?: throw IllegalStateException("Open MnemoTXT once and choose your notes folder first")
    val inbox = (prefs(ctx).getString("inbox", "inbox") ?: "inbox").trim('/')
    if (inbox.isEmpty() || inbox.split('/').any { it == ".." || it.isEmpty() }) throw IllegalStateException("The inbox folder setting is not valid")
    val dir = File(notes, inbox)
    if (!dir.isDirectory && !dir.mkdirs()) throw IllegalStateException("cannot create ${dir.path}")
    return dir
  }

  fun inboxName(ctx: Context): String = (prefs(ctx).getString("inbox", "inbox") ?: "inbox").trim('/')

  /** Saves text as <inbox>/<date>_<time>.md; a subject becomes a heading. Returns the file. */
  fun saveText(ctx: Context, text: String, subject: String = ""): File {
    val body = if (subject.isNotEmpty() && !text.startsWith(subject)) "# $subject\n\n$text\n" else "$text\n"
    val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.ROOT).format(Date())
    val file = unique(dir(ctx), "$stamp.md")
    file.writeText(body)
    return file
  }

  // ── links (0.1.2): a shared web page becomes a note named after its title ──

  private val URL = Regex("""https?://[^\s<>"']+""")

  /** True when the shared text is a web link, maybe with the text selected on the page before it. */
  fun isLink(text: String): Boolean {
    val t = text.trim()
    val m = URL.find(t) ?: return false
    return t.length < 5_000 && (m.range.first == 0 || m.range.last == t.length - 1)
  }

  /**
   * Saves <inbox>/<title>.md: the title as a heading, the link, the selected
   * text as a quote and the day. The title is the shared subject, else the
   * page's own <title> (fetched, at most 4 s), else the site's name.
   * Runs network: call off the UI thread.
   */
  fun saveLink(ctx: Context, text: String, subject: String = ""): File {
    val url = URL.find(text)!!.value.trimEnd('.', ',', ')', ']')
    val selected = text.replace(url, "").trim().trim('"', '“', '”', '\'').trim()
    val title = subject.takeIf { it.isNotBlank() && !it.startsWith("http") }
      ?: pageTitle(url)
      ?: Uri.parse(url).host?.removePrefix("www.")
      ?: "Link"
    val day = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date())
    val quote = if (selected.isEmpty()) "" else selected.lines().joinToString("\n") { "> $it" } + "\n\n"
    val body = "# ${title.trim()}\n\n<$url>\n\n$quote*Clipped $day*\n"
    val name = title.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f#\\[\\]]+"), "-").replace(Regex("\\s+"), " ").trim().trim('.', '-').take(60).ifBlank { "Link" }
    val file = unique(dir(ctx), "$name.md")
    file.writeText(body)
    return file
  }

  /** The page's <title> (or og:title), or null. */
  private fun pageTitle(url: String): String? = try {
    val c = java.net.URL(url).openConnection() as java.net.HttpURLConnection
    c.connectTimeout = 4000
    c.readTimeout = 4000
    c.instanceFollowRedirects = true
    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Android) MnemoTXT")
    c.setRequestProperty("Accept", "text/html")
    try {
      if (c.responseCode !in 200..299 || c.contentType?.contains("html") != true) null
      else {
        val head = c.inputStream.use { s ->
          val buf = java.io.ByteArrayOutputStream()
          val chunk = ByteArray(16 * 1024)
          while (buf.size() < 256 * 1024) { val n = s.read(chunk); if (n < 0) break; buf.write(chunk, 0, n) }
          buf.toString("UTF-8")
        }
        val og = Regex("""<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)""", RegexOption.IGNORE_CASE).find(head)?.groupValues?.get(1)
        val t = og ?: Regex("""<title[^>]*>([^<]{1,300})</title>""", RegexOption.IGNORE_CASE).find(head)?.groupValues?.get(1)
        t?.let { android.text.Html.fromHtml(it, android.text.Html.FROM_HTML_MODE_LEGACY).toString().replace(Regex("\\s+"), " ").trim() }?.ifBlank { null }
      }
    } finally { c.disconnect() }
  } catch (e: Exception) { null }

  /** name.md, name (2).md, name (3).md … */
  fun unique(dir: File, name: String): File {
    var f = File(dir, name)
    val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
    var n = 2
    while (f.exists()) {
      f = File(dir, "${name.substring(0, dot)} ($n)${name.substring(dot)}")
      n++
    }
    return f
  }
}
