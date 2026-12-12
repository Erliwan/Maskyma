package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

//go:embed payload.zip
var payload []byte
var paths = []string{"data/obs-plugins/maskyma-obs/locale/fr-FR.ini", "data/obs-plugins/maskyma-obs/locale/en-US.ini", "obs-plugins/64bit/maskyma-obs.dll"}

func valid(dir string) bool {
	if !filepath.IsAbs(dir) {
		return false
	}
	for _, name := range []string{"obs64.exe", "obs.dll"} {
		st, e := os.Stat(filepath.Join(dir, "bin", "64bit", name))
		if e != nil || !st.Mode().IsRegular() {
			return false
		}
	}
	return true
}
func install(dir string) (backup string, err error) {
	if !valid(dir) {
		return "", errors.New("Dossier OBS Studio x64 introuvable.")
	}
	if fmt.Sprintf("%x", sha256.Sum256(payload)) != "012337ffd28962c1efb20732c8e7837ad4e1b26e34d2ae323c357a1d10c1f5bb" {
		return "", errors.New("Archive endommagée.")
	}
	z, e := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if e != nil {
		return "", e
	}
	r, e := os.OpenRoot(dir)
	if e != nil {
		return "", e
	}
	defer r.Close()
	tmp := "Maskyma-" + time.Now().Format("20060102-150405.000000000")
	if e = r.Mkdir(tmp, 0700); e != nil {
		return "", e
	}
	var moved, added []string
	defer func() {
		if err != nil {
			var failed error
			for _, p := range added {
				failed = errors.Join(failed, r.Remove(p))
			}
			for _, p := range moved {
				failed = errors.Join(failed, r.Rename(tmp+"/previous/"+p, p))
			}
			if failed != nil {
				err = fmt.Errorf("%w\nRestauration à vérifier dans %s : %v", err, filepath.Join(dir, tmp), failed)
				return
			}
		}
		if err != nil || len(moved) == 0 {
			r.RemoveAll(tmp)
		} else {
			r.RemoveAll(tmp + "/new")
			backup = filepath.Join(dir, tmp, "previous")
		}
	}()
	// Prepare all files before replacing the old version. Install the DLL last.
	for _, p := range paths {
		h, e := z.Open(p)
		if e != nil {
			return "", e
		}
		b, e := io.ReadAll(h)
		h.Close()
		if e != nil {
			return "", e
		}
		for _, prefix := range []string{"", tmp + "/previous/", tmp + "/new/"} {
			if e = r.MkdirAll(filepath.Dir(prefix+p), 0755); e != nil {
				return "", e
			}
		}
		if e = r.WriteFile(tmp+"/new/"+p, b, 0644); e != nil {
			return "", e
		}
		check, e := r.ReadFile(tmp + "/new/" + p)
		if e != nil || !bytes.Equal(b, check) {
			return "", fmt.Errorf("Copie incomplète de %s", p)
		}
	}
	for _, p := range paths {
		st, e := r.Lstat(p)
		if e == nil {
			if !st.Mode().IsRegular() {
				return "", fmt.Errorf("Fichier inhabituel : %s", p)
			}
			if e = r.Rename(p, tmp+"/previous/"+p); e != nil {
				return "", e
			}
			moved = append(moved, p)
		} else if !os.IsNotExist(e) {
			return "", e
		}
		if e = r.Rename(tmp+"/new/"+p, p); e != nil {
			return "", e
		}
		added = append(added, p)
	}
	return "", nil
}
