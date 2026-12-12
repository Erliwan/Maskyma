package main

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func put(t *testing.T, dir, path string) {
	f := filepath.Join(dir, path)
	if e := os.MkdirAll(filepath.Dir(f), 0755); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(f, []byte("original"), 0644); e != nil {
		t.Fatal(e)
	}
}
func obs(t *testing.T) string {
	dir := filepath.Join(t.TempDir(), "Dossier spécial OBS")
	put(t, dir, "bin/64bit/obs64.exe")
	put(t, dir, "bin/64bit/obs.dll")
	return dir
}
func TestInstallAndUpgrade(t *testing.T) {
	dir := obs(t)
	put(t, dir, "data/user.ini")
	z, _ := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	for _, upgrade := range []bool{false, true} {
		if upgrade {
			for _, p := range paths {
				put(t, dir, p)
			}
		}
		b, e := install(dir)
		if e != nil || (b != "") != upgrade {
			t.Fatal(b, e)
		}
		for _, p := range paths {
			f, _ := z.Open(p)
			expected, _ := io.ReadAll(f)
			f.Close()
			data, _ := os.ReadFile(filepath.Join(dir, p))
			if !bytes.Equal(data, expected) {
				t.Fatal(p)
			}
			if upgrade {
				old, _ := os.ReadFile(filepath.Join(b, p))
				if string(old) != "original" {
					t.Fatal(p)
				}
			}
		}
		user, _ := os.ReadFile(filepath.Join(dir, "data/user.ini"))
		if string(user) != "original" {
			t.Fatal("user file")
		}
	}
}
func TestRollback(t *testing.T) {
	d := obs(t)
	put(t, d, paths[0])
	put(t, d, paths[2]+"/blocked")
	if _, e := install(d); e == nil {
		t.Fatal("expected failure")
	}
	b, _ := os.ReadFile(filepath.Join(d, paths[0]))
	if string(b) != "original" {
		t.Fatal("rollback")
	}
	if _, e := os.Stat(filepath.Join(d, paths[1])); !os.IsNotExist(e) {
		t.Fatal("partial copy")
	}
}
func TestMissingOBS(t *testing.T) {
	if _, e := install(t.TempDir()); e == nil {
		t.Fatal("missing OBS")
	}
}
func TestCorrupt(t *testing.T) {
	payload[0] ^= 1
	defer func() { payload[0] ^= 1 }()
	if _, e := install(obs(t)); e == nil {
		t.Fatal("invalid payload")
	}
}
