// Package vault is the notes folder as the web app sees it. Every path is
// relative to the root and is checked twice: lexically (no "..", no absolute
// paths) and after resolving symlinks (it must still be inside the root).
// Files are then opened through an os.Root handle on the notes folder, so a
// link swapped in between the check and the open still cannot lead outside.
// Behaviour matches the desktop app (app/src/files.rs): atomic writes with a
// modification-time check, and the same trash (<app folder>/trash, default
// logs/mnemostxt/trash) and ledger. A read-only vault (the demo) refuses every
// change with DENIED.
package vault

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"gitlab.com/niharokz/mnemostxt/server/internal/httpx"
)

const (
	DefaultAppDir = "logs/mnemostxt" // the app's folder inside the notes folder (settings.json too)
	Ledger        = ".mnemostxt-trash.tsv"
)

type Vault struct {
	Root     string // absolute, symlinks resolved
	MaxSize  int64
	Hidden   map[string]bool // skipped by search
	App      string          // app folder, relative (MNEMOSTXT_APP_DIR)
	ReadOnly bool            // the demo: nothing may change
	root     *os.Root        // every open goes through it: the kernel refuses anything outside
}

// rel turns a checked path (from Abs) into one the root handle accepts.
// Symlinks are resolved first: links that stay inside the notes folder keep
// working (os.Root refuses absolute links), escaping ones are refused.
func (v *Vault) rel(p string) (string, error) {
	real, err := filepath.EvalSymlinks(p)
	if err != nil {
		return "", err
	}
	r, err := filepath.Rel(v.Root, real)
	if err != nil || r == ".." || strings.HasPrefix(r, ".."+string(filepath.Separator)) {
		return "", fs.ErrPermission
	}
	return r, nil
}

// TrashDir is <app folder>/trash, relative to the root.
func (v *Vault) TrashDir() string { return v.App + "/trash" }

func (v *Vault) denyWrite() error {
	if v.ReadOnly {
		return httpx.Errorf(http.StatusForbidden, "DENIED", "the demo is read-only")
	}
	return nil
}

func New(root string, maxSize int64, hidden []string) (*Vault, error) {
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	real, err := filepath.EvalSymlinks(abs)
	if err != nil {
		return nil, fmt.Errorf("notes folder %s: %w", root, err)
	}
	st, err := os.Stat(real)
	if err != nil || !st.IsDir() {
		return nil, fmt.Errorf("notes folder %s is not a folder", root)
	}
	h := map[string]bool{}
	for _, x := range hidden {
		h[x] = true
	}
	handle, err := os.OpenRoot(real)
	if err != nil {
		return nil, fmt.Errorf("notes folder %s: %w", root, err)
	}
	return &Vault{Root: real, MaxSize: maxSize, Hidden: h, App: DefaultAppDir, root: handle}, nil
}

type Entry struct {
	Name  string `json:"name"`
	Dir   bool   `json:"dir"`
	Size  int64  `json:"size"`
	Mtime int64  `json:"mtime"`
}

type Stat struct {
	Dir   bool  `json:"dir"`
	Size  int64 `json:"size"`
	Mtime int64 `json:"mtime"`
}

func ms(t time.Time) int64 { return t.UnixMilli() }

func errNotFound(rel string) error {
	return httpx.Errorf(http.StatusNotFound, "NOT_FOUND", "%s not found", rel)
}

func ioErr(err error, rel string) error {
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return errNotFound(rel)
	case errors.Is(err, fs.ErrExist):
		return httpx.Errorf(http.StatusConflict, "EXISTS", "%s already exists", rel)
	case errors.Is(err, fs.ErrPermission):
		return httpx.Errorf(http.StatusForbidden, "DENIED", "no permission for %s", rel)
	case err != nil && strings.Contains(err.Error(), "path escapes"): // os.Root
		return httpx.Errorf(http.StatusForbidden, "DENIED", "%s points outside the notes folder", rel)
	}
	return err
}

// Clean turns a client path into a clean relative one ("" is the root).
func Clean(rel string) (string, error) {
	if strings.ContainsRune(rel, 0) || strings.Contains(rel, "\\") {
		return "", httpx.Errorf(http.StatusBadRequest, "INVALID", "invalid path")
	}
	c := path.Clean("/" + rel)
	if c == "/" {
		return "", nil
	}
	return strings.TrimPrefix(c, "/"), nil
}

// Abs maps a client path to a real path inside the root. The deepest existing
// part is resolved through symlinks and must stay inside the root.
func (v *Vault) Abs(rel string) (string, string, error) {
	c, err := Clean(rel)
	if err != nil {
		return "", "", err
	}
	full := filepath.Join(v.Root, filepath.FromSlash(c))
	probe, rest := full, ""
	for {
		if real, err := filepath.EvalSymlinks(probe); err == nil {
			resolved := filepath.Join(real, rest)
			if resolved != v.Root && !strings.HasPrefix(resolved, v.Root+string(filepath.Separator)) {
				return "", "", httpx.Errorf(http.StatusForbidden, "DENIED", "%s points outside the notes folder", c)
			}
			return full, c, nil
		}
		parent := filepath.Dir(probe)
		if parent == probe {
			return "", "", httpx.Errorf(http.StatusBadRequest, "INVALID", "invalid path")
		}
		rest = filepath.Join(filepath.Base(probe), rest)
		probe = parent
	}
}

func (v *Vault) List(rel string) ([]Entry, error) {
	p, c, err := v.Abs(rel)
	if err != nil {
		return nil, err
	}
	r, err := v.rel(p)
	if err != nil {
		return nil, ioErr(err, c)
	}
	dir, err := v.root.Open(r)
	if err != nil {
		return nil, ioErr(err, c)
	}
	des, err := dir.ReadDir(-1)
	_ = dir.Close()
	if err != nil {
		return nil, ioErr(err, c)
	}
	sort.Slice(des, func(i, j int) bool { return des[i].Name() < des[j].Name() })
	out := make([]Entry, 0, len(des))
	for _, d := range des {
		st, err := os.Stat(filepath.Join(p, d.Name())) // follow links
		if err != nil {
			if st, err = os.Lstat(filepath.Join(p, d.Name())); err != nil {
				continue
			}
		}
		e := Entry{Name: d.Name(), Dir: st.IsDir(), Mtime: ms(st.ModTime())}
		if !e.Dir {
			e.Size = st.Size()
		}
		out = append(out, e)
	}
	return out, nil
}

func (v *Vault) Stat(rel string) (*Stat, error) {
	p, c, err := v.Abs(rel)
	if err != nil {
		return nil, err
	}
	st, err := os.Stat(p)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, ioErr(err, c)
	}
	return &Stat{Dir: st.IsDir(), Size: st.Size(), Mtime: ms(st.ModTime())}, nil
}

func (v *Vault) Read(rel string) ([]byte, int64, error) {
	p, c, err := v.Abs(rel)
	if err != nil {
		return nil, 0, err
	}
	r, err := v.rel(p)
	if err != nil {
		return nil, 0, ioErr(err, c)
	}
	f, err := v.root.Open(r)
	if err != nil {
		return nil, 0, ioErr(err, c)
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, 0, ioErr(err, c)
	}
	if st.IsDir() {
		return nil, 0, httpx.Errorf(http.StatusBadRequest, "INVALID", "%s is a folder", c)
	}
	if st.Size() > v.MaxSize {
		return nil, 0, httpx.Errorf(http.StatusRequestEntityTooLarge, "TOO_LARGE", "%s is too large", c)
	}
	b, err := io.ReadAll(io.LimitReader(f, v.MaxSize+1))
	if err != nil {
		return nil, 0, ioErr(err, c)
	}
	if int64(len(b)) > v.MaxSize { // it grew while being read
		return nil, 0, httpx.Errorf(http.StatusRequestEntityTooLarge, "TOO_LARGE", "%s is too large", c)
	}
	return b, ms(st.ModTime()), nil
}

// Write replaces the file atomically. With expect >= 0 it refuses (CONFLICT)
// when the file on disk has another modification time.
func (v *Vault) Write(rel string, data []byte, expect int64) (int64, error) {
	if err := v.denyWrite(); err != nil {
		return 0, err
	}
	p, c, err := v.Abs(rel)
	if err != nil {
		return 0, err
	}
	if c == "" {
		return 0, httpx.Errorf(http.StatusBadRequest, "INVALID", "invalid path")
	}
	if int64(len(data)) > v.MaxSize {
		return 0, httpx.Errorf(http.StatusRequestEntityTooLarge, "TOO_LARGE", "file too large")
	}
	target := p
	if real, err := filepath.EvalSymlinks(p); err == nil {
		target = real // write through links
	}
	st, statErr := os.Stat(target)
	if statErr == nil {
		if st.IsDir() {
			return 0, httpx.Errorf(http.StatusBadRequest, "INVALID", "%s is a folder", c)
		}
		if expect >= 0 && ms(st.ModTime()) != expect {
			return 0, httpx.Errorf(http.StatusConflict, "CONFLICT", "%s changed on disk", c)
		}
	}
	dir := filepath.Dir(target)
	if _, err := os.Stat(dir); err != nil {
		return 0, ioErr(err, path.Dir(c))
	}
	rdir, err := v.rel(dir)
	if err != nil {
		return 0, ioErr(err, path.Dir(c))
	}
	var rnd [6]byte
	_, _ = rand.Read(rnd[:])
	tmp, err := v.root.OpenFile(filepath.Join(rdir, ".~"+filepath.Base(target)+"."+hex.EncodeToString(rnd[:])+".mnemostxt-tmp"), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return 0, ioErr(err, c)
	}
	tmpPath := filepath.Join(dir, filepath.Base(tmp.Name()))
	_, werr := tmp.Write(data)
	if werr == nil {
		werr = tmp.Sync()
	}
	if cerr := tmp.Close(); werr == nil {
		werr = cerr
	}
	if werr == nil && statErr == nil {
		_ = os.Chmod(tmpPath, st.Mode().Perm())
	} else if werr == nil {
		_ = os.Chmod(tmpPath, 0o644)
	}
	if werr == nil {
		werr = os.Rename(tmpPath, target)
	}
	if werr != nil {
		_ = os.Remove(tmpPath)
		return 0, ioErr(werr, c)
	}
	st, err = os.Stat(target)
	if err != nil {
		return 0, ioErr(err, c)
	}
	return ms(st.ModTime()), nil
}

func (v *Vault) MkdirAll(rel string) error {
	if err := v.denyWrite(); err != nil {
		return err
	}
	p, c, err := v.Abs(rel)
	if err != nil {
		return err
	}
	return ioErr(os.MkdirAll(p, 0o755), c)
}

func (v *Vault) Create(rel string) (int64, error) {
	if err := v.denyWrite(); err != nil {
		return 0, err
	}
	p, c, err := v.Abs(rel)
	if err != nil {
		return 0, err
	}
	rdir, err := v.rel(filepath.Dir(p))
	if err != nil {
		return 0, ioErr(err, path.Dir(c))
	}
	f, err := v.root.OpenFile(filepath.Join(rdir, filepath.Base(p)), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return 0, ioErr(err, c)
	}
	st, _ := f.Stat()
	_ = f.Close()
	return ms(st.ModTime()), nil
}

func (v *Vault) Rename(from, to string) error {
	if err := v.denyWrite(); err != nil {
		return err
	}
	pf, cf, err := v.Abs(from)
	if err != nil {
		return err
	}
	pt, ct, err := v.Abs(to)
	if err != nil {
		return err
	}
	if cf == "" || ct == "" {
		return httpx.Errorf(http.StatusBadRequest, "INVALID", "cannot rename the notes folder")
	}
	if _, err := os.Lstat(pf); err != nil {
		return ioErr(err, cf)
	}
	if _, err := os.Lstat(pt); err == nil && !strings.EqualFold(pf, pt) {
		return httpx.Errorf(http.StatusConflict, "EXISTS", "%s already exists", ct)
	}
	if err := os.MkdirAll(filepath.Dir(pt), 0o755); err != nil {
		return ioErr(err, ct)
	}
	return ioErr(os.Rename(pf, pt), cf)
}

// Trash moves an item into logs/mnemostxt/trash/ and records it in the ledger.
// Remove deletes one file inside the app folder (an emptied scratch file).
// Notes themselves only ever go to the trash.
func (v *Vault) Remove(rel string) error {
	if err := v.denyWrite(); err != nil {
		return err
	}
	p, c, err := v.Abs(rel)
	if err != nil {
		return err
	}
	st, err := os.Lstat(p)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return ioErr(err, c)
	}
	if st.IsDir() {
		return httpx.Errorf(http.StatusBadRequest, "INVALID", "%s is a folder", c)
	}
	// the app's own files, or an empty file (a new tab's note that was left empty)
	if !strings.HasPrefix(c, v.App+"/") && !(st.Mode().IsRegular() && st.Size() == 0) {
		return httpx.Errorf(http.StatusForbidden, "DENIED", "%s is not in the app folder and not empty", c)
	}
	return ioErr(os.Remove(p), c)
}

// ValidAppDir checks MNEMOSTXT_APP_DIR: relative, plain names, no "..".
func ValidAppDir(rel string) (string, error) {
	c := strings.Trim(strings.TrimSpace(rel), "/")
	ok := c != "" && len(c) <= 200
	for _, part := range strings.Split(c, "/") {
		if part == "" || part == "." || part == ".." || strings.ContainsAny(part, `\:*?"<>|`) {
			ok = false
		}
	}
	if !ok {
		return "", fmt.Errorf("%q is not a valid app folder (use names like logs/mnemostxt)", rel)
	}
	return c, nil
}

// Trash moves rel into the app folder's trash and answers where it went
// (relative to the notes folder), so the app can offer Undo.
func (v *Vault) Trash(rel string) (string, error) {
	if err := v.denyWrite(); err != nil {
		return "", err
	}
	p, c, err := v.Abs(rel)
	if err != nil {
		return "", err
	}
	if c == "" || c == v.TrashDir() || strings.HasPrefix(c, v.TrashDir()+"/") {
		return "", httpx.Errorf(http.StatusBadRequest, "INVALID", "cannot trash the notes folder or the trash itself")
	}
	if _, err := os.Lstat(p); err != nil {
		return "", ioErr(err, c)
	}
	trash := filepath.Join(v.Root, filepath.FromSlash(v.TrashDir()))
	if err := os.MkdirAll(trash, 0o755); err != nil {
		return "", ioErr(err, v.TrashDir())
	}
	name := filepath.Base(p)
	dest := filepath.Join(trash, name)
	for n := 1; ; n++ {
		if _, err := os.Lstat(dest); errors.Is(err, fs.ErrNotExist) {
			break
		}
		ext := filepath.Ext(name)
		stem := strings.TrimSuffix(name, ext)
		if stem == "" {
			stem, ext = name, ""
		}
		dest = filepath.Join(trash, fmt.Sprintf("%s (%d)%s", stem, n, ext))
	}
	if err := os.Rename(p, dest); err != nil {
		return "", ioErr(err, c)
	}
	f, err := os.OpenFile(filepath.Join(trash, Ledger), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err == nil {
		fmt.Fprintf(f, "%s\t%s\t%d\n", filepath.Base(dest), c, time.Now().Unix())
		_ = f.Close()
	}
	return v.TrashDir() + "/" + filepath.Base(dest), nil
}

type PurgeResult struct {
	Removed int   `json:"removed"`
	Bytes   int64 `json:"bytes"`
}

// Purge deletes trash items older than days (ledger time, else mtime).
// The only place the web app deletes anything.
func (v *Vault) Purge(days int, now time.Time) (PurgeResult, error) {
	if err := v.denyWrite(); err != nil {
		return PurgeResult{}, err
	}
	trash := filepath.Join(v.Root, filepath.FromSlash(v.TrashDir()))
	ledgerPath := filepath.Join(trash, Ledger)
	when := map[string]int64{}
	var lines []string
	if b, err := os.ReadFile(ledgerPath); err == nil {
		for _, l := range strings.Split(strings.TrimRight(string(b), "\n"), "\n") {
			cols := strings.Split(l, "\t")
			if len(cols) >= 3 {
				if t, err := strconv.ParseInt(cols[2], 10, 64); err == nil {
					when[cols[0]] = t
					lines = append(lines, l)
				}
			}
		}
	}
	cutoff := now.Add(-time.Duration(days) * 24 * time.Hour).Unix()
	var out PurgeResult
	des, err := os.ReadDir(trash)
	if err != nil {
		return out, nil
	}
	gone := map[string]bool{}
	for _, d := range des {
		name := d.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		t, ok := when[name]
		if !ok {
			if info, err := d.Info(); err == nil {
				t = info.ModTime().Unix()
			} else {
				continue
			}
		}
		if t > cutoff {
			continue
		}
		p := filepath.Join(trash, name)
		size := dirSize(p)
		if err := os.RemoveAll(p); err == nil {
			out.Removed++
			out.Bytes += size
			gone[name] = true
		}
	}
	var keep strings.Builder
	for _, l := range lines {
		if !gone[strings.SplitN(l, "\t", 2)[0]] {
			keep.WriteString(l + "\n")
		}
	}
	_ = os.WriteFile(ledgerPath, []byte(keep.String()), 0o644)
	return out, nil
}

func dirSize(p string) int64 {
	var n int64
	_ = filepath.WalkDir(p, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if info, err := d.Info(); err == nil {
				n += info.Size()
			}
		}
		return nil
	})
	return n
}

type Hit struct {
	Path string `json:"path"`
	Line int    `json:"line"`
	Col  int    `json:"col"`
	Text string `json:"text"`
}

// Search finds lines matching query in every text file under the root.
func (v *Vault) Search(query string, isRegex, caseSensitive bool, max int) ([]Hit, error) {
	if query == "" {
		return []Hit{}, nil
	}
	pat := query
	if !isRegex {
		pat = regexp.QuoteMeta(query)
	}
	if !caseSensitive {
		pat = "(?i)" + pat
	}
	re, err := regexp.Compile(pat)
	if err != nil {
		return nil, httpx.Errorf(http.StatusBadRequest, "INVALID", "bad pattern: %v", err)
	}
	out := []Hit{}
	errStop := errors.New("enough")
	walkErr := filepath.WalkDir(v.Root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() && p == filepath.Join(v.Root, filepath.FromSlash(v.App)) {
			return filepath.SkipDir // settings and trash are not searched
		}
		if p != v.Root && v.Hidden[d.Name()] {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil || info.Size() > 4<<20 {
			return nil
		}
		f, err := os.Open(p)
		if err != nil {
			return nil
		}
		defer f.Close()
		rel, _ := filepath.Rel(v.Root, p)
		rel = filepath.ToSlash(rel)
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 64<<10), 4<<20)
		for n := 1; sc.Scan(); n++ {
			line := sc.Bytes()
			if n == 1 && containsNUL(line) {
				return nil
			}
			if loc := re.FindIndex(line); loc != nil {
				text := string(line)
				if utf8.RuneCountInString(text) > 300 {
					text = string([]rune(text)[:300])
				}
				out = append(out, Hit{Path: rel, Line: n, Col: utf8.RuneCount(line[:loc[0]]) + 1, Text: text})
				if len(out) >= max {
					return errStop
				}
			}
		}
		return nil
	})
	if walkErr != nil && walkErr != errStop {
		return nil, walkErr
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out, nil
}

// TreeFile is one file of Tree: its path inside the notes folder, size and time.
type TreeFile struct {
	Rel   string `json:"rel"`
	Size  int64  `json:"size"`
	Mtime int64  `json:"mtime"`
}

// Tree lists every file of the notes folder in one walk (the app's index for
// Go to file, Quick find and links). The app folder, hidden names and
// symlinked folders are left out; at most max files.
func (v *Vault) Tree(max int) ([]TreeFile, error) {
	out := []TreeFile{}
	errStop := errors.New("enough")
	walkErr := filepath.WalkDir(v.Root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() && p == filepath.Join(v.Root, filepath.FromSlash(v.App)) {
			return filepath.SkipDir
		}
		if p != v.Root && v.Hidden[d.Name()] {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		rel, _ := filepath.Rel(v.Root, p)
		out = append(out, TreeFile{Rel: filepath.ToSlash(rel), Size: info.Size(), Mtime: ms(info.ModTime())})
		if len(out) >= max {
			return errStop
		}
		return nil
	})
	if walkErr != nil && walkErr != errStop {
		return nil, walkErr
	}
	return out, nil
}

func containsNUL(b []byte) bool {
	for _, c := range b {
		if c == 0 {
			return true
		}
	}
	return false
}
