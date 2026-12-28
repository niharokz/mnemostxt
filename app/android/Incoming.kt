package ar.nih.mnemostxt

// A file that another app hands over: "Open with MnemoTXT" (MainActivity) and
// "Save to MnemoTXT" (ShareActivity). Only content:// links of other apps are
// taken: a file:// link or one of this app's own could make it read or copy its
// private files.
// "Open with" makes a copy in the app's cache (opened/<id>/<name>), as the link
// works only for a moment; the page shows it read-only and can keep it
// (frontend: app.keepCopy). Copies older than a week go away.

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File

object Incoming {
  const val MAX_SAVE = 200L * 1024 * 1024
  private const val MAX_OPEN = 50L * 1024 * 1024 // what the editor opens (frontend: MAX_OPEN)
  private const val KEEP_MS = 7L * 24 * 3600 * 1000

  fun dir(ctx: Context) = File(ctx.cacheDir, "opened")

  fun allowed(ctx: Context, uri: Uri): Boolean {
    if (uri.scheme != "content") return false
    val authority = uri.authority?.substringAfterLast('@') ?: return false // "0@name" is the same provider
    return !authority.startsWith(ctx.packageName)
  }

  /** The file's own name, safe for a file system. */
  fun name(ctx: Context, uri: Uri, fallback: String): String {
    val shown = try {
      ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
    } catch (e: Exception) { null }
    val name = (shown ?: uri.lastPathSegment?.substringAfterLast('/')).orEmpty().replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").takeLast(150)
    return if (name.isBlank() || name == "." || name == "..") fallback else name
  }

  /** Writes what the link holds to `file`; a file that is too large or breaks off leaves nothing. */
  fun copy(ctx: Context, uri: Uri, file: File, max: Long) {
    try {
      ctx.contentResolver.openInputStream(uri).use { input ->
        requireNotNull(input) { "cannot read ${file.name}" }
        file.outputStream().use { out ->
          val buf = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > max) throw IllegalStateException("${file.name} is larger than ${max / 1048576} MB")
            out.write(buf, 0, n)
          }
        }
      }
    } catch (e: Exception) {
      file.delete()
      throw e
    }
  }

  /** "Open with": the copy's path. The same link gives the same path again. Call off the UI thread. */
  fun open(ctx: Context, uri: Uri): String {
    if (!allowed(ctx, uri)) throw IllegalStateException("MnemoTXT cannot open this link")
    val old = System.currentTimeMillis() - KEEP_MS
    dir(ctx).listFiles()?.forEach { if (it.lastModified() < old) it.deleteRecursively() }
    val folder = File(dir(ctx), Integer.toHexString(uri.toString().hashCode()))
    if (!folder.isDirectory && !folder.mkdirs()) throw IllegalStateException("cannot create ${folder.name}")
    folder.setLastModified(System.currentTimeMillis())
    val file = File(folder, name(ctx, uri, "opened.txt"))
    copy(ctx, uri, file, MAX_OPEN)
    return file.absolutePath
  }
}
