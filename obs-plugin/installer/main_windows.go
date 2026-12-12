package main

import (
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func ptr(s string) *uint16 { v, _ := windows.UTF16PtrFromString(s); return v }
func msg(s string, style uint32) int32 {
	v, _ := windows.MessageBox(0, ptr(s), ptr("Maskyma OBS 1.1.3"), style|0x10000)
	return v
}
func running() (bool, error) {
	h, e := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if e != nil {
		return false, e
	}
	defer windows.CloseHandle(h)
	var p windows.ProcessEntry32
	p.Size = uint32(unsafe.Sizeof(p))
	for e = windows.Process32First(h, &p); e == nil; e = windows.Process32Next(h, &p) {
		if strings.EqualFold(windows.UTF16ToString(p.ExeFile[:]), "obs64.exe") {
			return true, nil
		}
	}
	if e == syscall.ERROR_NO_MORE_FILES {
		return false, nil
	}
	return false, e
}
func detect() string {
	for _, view := range []uint32{registry.WOW64_64KEY, registry.WOW64_32KEY} {
		k, e := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\OBS Studio`, registry.QUERY_VALUE|view)
		if e == nil {
			dir, _, _ := k.GetStringValue("")
			k.Close()
			if valid(dir) {
				return dir
			}
		}
	}
	dir := filepath.Join(os.Getenv("ProgramFiles"), "obs-studio")
	if valid(dir) {
		return dir
	}
	return choose()
}

// OPENFILENAMEW for non-standard installations.
type fileDialog struct {
	size                           uint32
	owner, instance                uintptr
	filter, custom                 *uint16
	maxCustom, index               uint32
	file                           *uint16
	max                            uint32
	fileTitle                      *uint16
	maxTitle                       uint32
	dir, title                     *uint16
	flags                          uint32
	offset, ext                    uint16
	def                            *uint16
	data, hook, template, reserved uintptr
	reserved2, flagsEx             uint32
}

func choose() string {
	var buf [32768]uint16
	filter := append(windows.StringToUTF16("OBS Studio (obs64.exe)"), windows.StringToUTF16("obs64.exe")...)
	filter = append(filter, 0)
	d := fileDialog{file: &buf[0], max: uint32(len(buf)), filter: &filter[0], index: 1, title: ptr("Sélectionnez obs64.exe dans le dossier bin puis 64bit d’OBS Studio"), flags: 0x80000 | 0x1000 | 0x800 | 8}
	d.size = uint32(unsafe.Sizeof(d))
	ok, _, _ := windows.NewLazySystemDLL("comdlg32.dll").NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&d)))
	if ok == 0 {
		return ""
	}
	file := windows.UTF16ToString(buf[:])
	dir := filepath.Dir(filepath.Dir(filepath.Dir(file)))
	if !valid(dir) || !strings.EqualFold(filepath.Join(dir, "bin", "64bit", "obs64.exe"), file) {
		msg("Sélection incorrecte. Choisissez le fichier bin\\64bit\\obs64.exe de votre installation OBS Studio.", 16)
		return ""
	}
	return dir
}
func main() {
	dir := detect()
	if dir == "" {
		return
	}
	for {
		open, e := running()
		if e != nil {
			msg("Impossible de vérifier si OBS est fermé.\n"+e.Error(), 16)
			return
		}
		if !open {
			break
		}
		if msg("OBS Studio est ouvert.\n\nUne fois votre diffusion ou votre enregistrement terminé, quittez OBS puis cliquez sur Réessayer.", 5|48) != 4 {
			return
		}
	}
	backup, e := install(dir)
	if e != nil {
		msg("Installation interrompue.\n\n"+e.Error(), 16)
		return
	}
	text := "Maskyma OBS 1.1.3 est installé.\n\nOuvrez OBS Studio, puis Outils → Maskyma."
	if backup != "" {
		text += "\n\nSauvegarde des fichiers précédents\n" + backup
	}
	msg(text, 64)
}
