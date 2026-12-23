package vault

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"gitlab.com/niharokz/mnemostxt/server/internal/httpx"
)

func newVault(t *testing.T) *Vault {
	t.Helper()
	dir := t.TempDir()
	v, err := New(dir, 1<<20, []string{".git", ".trash"})
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func code(err error) string {
	var he *httpx.Error
	if errors.As(err, &he) {
		return he.Code
	}
	return ""
}

func TestPathsStayInside(t *testing.T) {
	v := newVault(t)
	for _, bad := range []string{"../x", "a/../../x", "/etc/passwd/../../.."} {
		p, c, err := v.Abs(bad)
		if err != nil {
			continue
		}
		if c != "" && filepath.Dir(p) != v.Root && !isUnder(p, v.Root) {
			t.Fatalf("%q escaped to %s", bad, p)
		}
	}
	if _, _, err := v.Abs("a\\b"); code(err) != "INVALID" {
		t.Fatalf("backslash path accepted: %v", err)
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(v.Root, "link")); err != nil {
		t.Skip("symlinks not available")
	}
	if _, _, err := v.Abs("link/secret.txt"); code(err) != "DENIED" {
		t.Fatalf("symlink escape not refused: %v", err)
	}
	if _, err := v.Write("link/new.txt", []byte("x"), -1); code(err) != "DENIED" {
		t.Fatalf("write through escaping link: %v", err)
	}
}

func isUnder(p, root string) bool {
	rel, err := filepath.Rel(root, p)
	return err == nil && rel != ".." && !filepath.IsAbs(rel) && (len(rel) < 3 || rel[:3] != "../")
}

func TestWriteReadConflict(t *testing.T) {
	v := newVault(t)
	m1, err := v.Write("a.md", []byte("one"), -1)
	if err != nil {
		t.Fatal(err)
	}
	b, m, err := v.Read("a.md")
	if err != nil || string(b) != "one" || m != m1 {
		t.Fatalf("read %q %d %v", b, m, err)
	}
	if _, err := v.Write("a.md", []byte("two"), m1-5000); code(err) != "CONFLICT" {
		t.Fatalf("want CONFLICT, got %v", err)
	}
	if _, err := v.Write("a.md", []byte("two"), m1); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Write("missing/a.md", []byte("x"), -1); code(err) != "NOT_FOUND" {
		t.Fatalf("write into a missing folder: %v", err)
	}
	if _, err := v.Write("big.md", make([]byte, 2<<20), -1); code(err) != "TOO_LARGE" {
		t.Fatalf("size limit: %v", err)
	}
	des, _ := os.ReadDir(v.Root)
	if len(des) != 1 {
		t.Fatalf("temp files left: %v", des)
	}
}

func TestCreateRenameTrashPurge(t *testing.T) {
	v := newVault(t)
	if err := v.MkdirAll("sub/deep"); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Create("sub/a.md"); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Create("sub/a.md"); code(err) != "EXISTS" {
		t.Fatalf("create twice: %v", err)
	}
	if err := v.Rename("sub/a.md", "b.md"); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Trash("b.md"); err != nil {
		t.Fatal(err)
	}
	_, _ = v.Write("b.md", []byte("again"), -1)
	if _, err := v.Trash("b.md"); err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"b.md", "b (1).md"} {
		if _, err := os.Stat(filepath.Join(v.Root, filepath.FromSlash(v.TrashDir()), n)); err != nil {
			t.Fatalf("%s not in trash", n)
		}
	}
	if _, err := v.Trash(""); code(err) != "INVALID" {
		t.Fatal("trashing the root must fail")
	}
	r, _ := v.Purge(30, time.Now())
	if r.Removed != 0 {
		t.Fatalf("purged fresh items: %+v", r)
	}
	r, _ = v.Purge(30, time.Now().Add(31*24*time.Hour))
	if r.Removed != 2 {
		t.Fatalf("purge: %+v", r)
	}
	st, _ := v.Stat("nope.md")
	if st != nil {
		t.Fatal("stat of missing file")
	}
}

func TestSearch(t *testing.T) {
	v := newVault(t)
	_ = v.MkdirAll(".git")
	_, _ = v.Write("a.md", []byte("hello world\nHello again"), -1)
	_, _ = v.Write(".git/x", []byte("hello"), -1)
	_, _ = v.Write("bin", []byte("hello\x00"), -1)
	hits, err := v.Search("hello", false, false, 100)
	if err != nil || len(hits) != 2 {
		t.Fatalf("hits %v %v", hits, err)
	}
	hits, _ = v.Search("Hello", false, true, 100)
	if len(hits) != 1 || hits[0].Line != 2 {
		t.Fatalf("case-sensitive %v", hits)
	}
	if _, err := v.Search("(", true, false, 10); code(err) != "INVALID" {
		t.Fatal("bad regex accepted")
	}
}

func TestRemoveOnlyInAppDir(t *testing.T) {
	v := newVault(t)
	v.App = "logs/app"
	_ = v.MkdirAll("logs/app/scratch")
	_, _ = v.Write("logs/app/scratch/s.txt", []byte("x"), -1)
	_, _ = v.Write("note.md", []byte("x"), -1)
	if err := v.Remove("logs/app/scratch/s.txt"); err != nil {
		t.Fatal(err)
	}
	if st, _ := v.Stat("logs/app/scratch/s.txt"); st != nil {
		t.Fatal("not removed")
	}
	if err := v.Remove("note.md"); code(err) != "DENIED" {
		t.Fatalf("removed a note: %v", err)
	}
	// an empty note (a new tab left empty) may go
	_, _ = v.Write("inbox/web_01.md", []byte{}, -1)
	if err := v.Remove("inbox/web_01.md"); err != nil {
		t.Fatalf("empty note not removed: %v", err)
	}
	if st, _ := v.Stat("inbox/web_01.md"); st != nil {
		t.Fatal("empty note still there")
	}
	if err := v.Remove("logs/app/scratch"); code(err) != "INVALID" {
		t.Fatalf("removed a folder: %v", err)
	}
	if err := v.Remove("logs/app/../../note.md"); err == nil {
		t.Fatal("escaped")
	}
	if _, err := ValidAppDir("../x"); err == nil {
		t.Fatal("bad app dir accepted")
	}
	if c, _ := ValidAppDir("/logs/x/"); c != "logs/x" {
		t.Fatal(c)
	}
}

func TestReadOnly(t *testing.T) {
	v := newVault(t)
	_, _ = v.Write("a.md", []byte("x"), -1)
	v.ReadOnly = true
	if _, err := v.Write("a.md", []byte("y"), -1); code(err) != "DENIED" {
		t.Fatal("write allowed")
	}
	if _, err := v.Trash("a.md"); code(err) != "DENIED" {
		t.Fatal("trash allowed")
	}
	if err := v.Rename("a.md", "b.md"); code(err) != "DENIED" {
		t.Fatal("rename allowed")
	}
	if b, _, err := v.Read("a.md"); err != nil || string(b) != "x" {
		t.Fatal("read failed")
	}
}

// Links that stay inside the notes folder work (absolute ones too); a link
// that leaves it is refused for reading, listing and creating.
func TestLinksThroughRoot(t *testing.T) {
	v := newVault(t)
	if _, err := v.Write("real.md", []byte("hello"), -1); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(v.Root, "real.md"), filepath.Join(v.Root, "abs.md")); err != nil {
		t.Skip("symlinks not available")
	}
	_ = os.Symlink("real.md", filepath.Join(v.Root, "rel.md"))
	for _, name := range []string{"abs.md", "rel.md"} {
		if b, _, err := v.Read(name); err != nil || string(b) != "hello" {
			t.Fatalf("read %s: %q %v", name, b, err)
		}
	}
	if _, err := v.Write("abs.md", []byte("changed"), -1); err != nil {
		t.Fatalf("write through an inside link: %v", err)
	}
	if b, _, _ := v.Read("real.md"); string(b) != "changed" {
		t.Fatalf("the link's target was not written: %q", b)
	}
	outside := t.TempDir()
	_ = os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("no"), 0o644)
	_ = os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(v.Root, "leak.txt"))
	_ = os.Symlink(outside, filepath.Join(v.Root, "out"))
	if _, _, err := v.Read("leak.txt"); code(err) != "DENIED" {
		t.Fatalf("read through an escaping link: %v", err)
	}
	if _, err := v.List("out"); code(err) != "DENIED" {
		t.Fatalf("list through an escaping link: %v", err)
	}
	if _, err := v.Create("out/new.md"); code(err) != "DENIED" {
		t.Fatalf("create through an escaping link: %v", err)
	}
	if l, err := v.List(""); err != nil || len(l) != 5 {
		t.Fatalf("list: %v %v", l, err)
	}
}

func TestTrashSaysWhere(t *testing.T) {
	v := newVault(t)
	v.App = "logs/app"
	_, _ = v.Write("n.md", []byte("x"), -1)
	to, err := v.Trash("n.md")
	if err != nil || to != "logs/app/trash/n.md" {
		t.Fatalf("trash went to %q (%v)", to, err)
	}
	if err := v.Rename(to, "n.md"); err != nil {
		t.Fatalf("undo: %v", err)
	}
}

func TestTree(t *testing.T) {
	v := newVault(t)
	v.App = "logs/app"
	_ = v.MkdirAll("logs/app")
	_ = v.MkdirAll("a/b")
	_, _ = v.Write("a/b/x.md", []byte("x"), -1)
	_, _ = v.Write("n.md", []byte("nn"), -1)
	_, _ = v.Write("logs/app/settings.json", []byte("{}"), -1)
	files, err := v.Tree(100)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]int64{}
	for _, f := range files {
		got[f.Rel] = f.Size
	}
	if len(got) != 2 || got["a/b/x.md"] != 1 || got["n.md"] != 2 {
		t.Fatalf("tree: %v", got)
	}
	if files, _ := v.Tree(1); len(files) != 1 {
		t.Fatalf("max ignored: %d", len(files))
	}
}
