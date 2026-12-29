// Command mnemostxt is the web server for the mnemostxt editor.
//
//	mnemostxt serve            run the server (default)
//	mnemostxt health           exit 0 when the local server answers (Docker HEALTHCHECK)
//	mnemostxt hash-password    read a password on stdin, print a bcrypt hash for .env
//	mnemostxt totp-secret      print a new authenticator secret for MNEMOSTXT_TOTP_SECRET
//	mnemostxt version
package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // the image has no time zones: without it, TZ is ignored and times are in UTC

	"gitlab.com/niharokz/mnemostxt/server/internal/auth"
	"gitlab.com/niharokz/mnemostxt/server/internal/config"
	"gitlab.com/niharokz/mnemostxt/server/internal/server"
	"gitlab.com/niharokz/mnemostxt/server/internal/vault"
	"gitlab.com/niharokz/mnemostxt/server/web"
)

// version is set at build time: -ldflags "-X main.version=$(cat VERSION)".
var version = "dev"

func main() {
	cmd := "serve"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	switch cmd {
	case "serve":
		serve()
	case "health":
		health()
	case "hash-password":
		hashPassword()
	case "totp-secret":
		secret, link := auth.NewTOTPSecret(os.Getenv("MNEMOSTXT_USER"))
		fmt.Printf("MNEMOSTXT_TOTP_SECRET=%s\n\nAdd it to your authenticator app by hand, or with this link:\n%s\n", secret, link)
	case "version", "--version", "-v":
		fmt.Println(version)
	default:
		fmt.Fprintf(os.Stderr, "usage: mnemostxt [serve|health|hash-password|totp-secret|version]\n")
		os.Exit(2)
	}
}

// serve loads the settings, opens the notes folder and runs the web server until a stop signal.
func serve() {
	log.SetFlags(log.LstdFlags | log.LUTC)
	cfg, err := config.Load(config.Getenv)
	if err != nil {
		log.Fatalf("config: %v", err)
	}
	v, err := vault.New(cfg.Notes, int64(cfg.MaxFileMB)<<20, cfg.Hidden)
	if err != nil {
		log.Fatalf("notes: %v", err)
	}
	if v.App, err = vault.ValidAppDir(cfg.AppDir); err != nil {
		log.Fatalf("config: MNEMOSTXT_APP_DIR: %v", err)
	}
	state := cfg.State
	if f, err := os.CreateTemp(state, ".probe"); err == nil {
		f.Close()
		os.Remove(f.Name())
	} else {
		log.Printf("state: %s is not writable (%v) — bans are kept in memory only", state, err)
		state = ""
	}
	var demo *vault.Vault
	if cfg.DemoUser != "" {
		if demo, err = demoVault(state, cfg); err != nil {
			log.Printf("demo: disabled (%v)", err)
			cfg.DemoUser, cfg.DemoPass = "", ""
		}
	}
	proxies, err := auth.ParseProxies(cfg.Proxies)
	if err != nil {
		log.Fatalf("config: MNEMOSTXT_TRUSTED_PROXIES: %v", err)
	}
	if cfg.TOTPSecret != "" {
		if _, err := auth.ParseTOTPSecret(cfg.TOTPSecret); err != nil {
			log.Fatalf("config: MNEMOSTXT_TOTP_SECRET: %v", err)
		}
	}
	a := auth.New(auth.Options{
		User: cfg.User, Password: cfg.Password, DemoUser: cfg.DemoUser, DemoPassword: cfg.DemoPass, Secret: cfg.Secret,
		BanAfter: cfg.BanAfter, BanFor: time.Duration(cfg.BanHours) * time.Hour, BanPrivate: cfg.BanPrivate, StateDir: state,
		TOTPSecret: cfg.TOTPSecret, TrustedProxies: proxies,
	})
	srv := &http.Server{
		Addr:              cfg.Listen,
		Handler:           server.New(cfg, a, v, demo, version),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}
	go func() {
		log.Printf("mnemostxt %s listening on %s — user %s, notes folder %s", version, cfg.Listen, a.Describe(), cfg.NotesName)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	log.Printf("stopped")
}

// demoVault copies the built-in sample notes (web/demo) to a fresh folder and
// opens it read-only. It is rebuilt on every start, so it never drifts.
func demoVault(state string, cfg *config.Config) (*vault.Vault, error) {
	var dir string
	var err error
	if state != "" {
		dir = filepath.Join(state, "demo-notes")
		err = os.RemoveAll(dir)
		if err == nil {
			err = os.MkdirAll(dir, 0o755)
		}
	} else {
		dir, err = os.MkdirTemp("", "mnemostxt-demo-")
	}
	if err != nil {
		return nil, err
	}
	src, _ := fs.Sub(web.Demo, "demo")
	if err := os.CopyFS(dir, src); err != nil {
		return nil, err
	}
	d, err := vault.New(dir, int64(cfg.MaxFileMB)<<20, cfg.Hidden)
	if err != nil {
		return nil, err
	}
	d.App = vault.DefaultAppDir
	d.ReadOnly = true
	return d, nil
}

func health() {
	addr := os.Getenv("MNEMOSTXT_LISTEN")
	if addr == "" {
		addr = ":8080"
	}
	if strings.HasPrefix(addr, ":") {
		addr = "127.0.0.1" + addr
	}
	c := &http.Client{Timeout: 4 * time.Second}
	res, err := c.Get("http://" + addr + "/health")
	if err != nil || res.StatusCode != http.StatusOK {
		os.Exit(1)
	}
}

func hashPassword() {
	fmt.Fprint(os.Stderr, "password: ")
	line, err := bufio.NewReader(os.Stdin).ReadString('\n')
	if err != nil && line == "" {
		log.Fatal("no password given")
	}
	h, err := auth.HashPassword(strings.TrimRight(line, "\r\n"))
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(h)
}
