//go:build !windows

package storage

import (
	"os"
	"syscall"
)

type fileKey struct{ dev, ino uint64 }

// onDisk is the space a file's blocks take (a sparse file can be far smaller than its length).
func (s *sizer) onDisk(info os.FileInfo) uint64 {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return uint64(info.Size())
	}
	if st.Nlink > 1 && !info.IsDir() && !s.once(fileKey{uint64(st.Dev), uint64(st.Ino)}) {
		return 0
	}
	return uint64(st.Blocks) * 512
}
