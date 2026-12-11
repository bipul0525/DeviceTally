package storage

import (
	"os"
	"syscall"
)

type fileKey struct{}

// Files whose data isn't on this disk: OneDrive, Dropbox and iCloud "online-only" placeholders.
const notHere = 0x1000 | 0x40000 | 0x400000 // OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS

// onDisk is the file's length (Windows doesn't report blocks), or nothing for a placeholder whose
// data is in the cloud; folders take no counted space.
func (s *sizer) onDisk(info os.FileInfo) uint64 {
	if info.IsDir() {
		return 0
	}
	if a, ok := info.Sys().(*syscall.Win32FileAttributeData); ok && a.FileAttributes&notHere != 0 {
		return 0
	}
	return uint64(info.Size())
}
