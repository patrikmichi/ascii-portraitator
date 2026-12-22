package fal

import (
	"image"
	"image/color"
	"runtime"
	"testing"
)

func allocated(work func()) uint64 {
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	work()
	runtime.ReadMemStats(&after)
	return after.TotalAlloc - before.TotalAlloc
}

// Scaling needs scratch memory in proportion to the pixels it reads, which has
// to stay bounded for the largest photo.
func TestShrinkMemory(t *testing.T) {
	const limit = 300 << 20
	// The largest photo, and the sizes that are reduced the least beforehand.
	for _, size := range []image.Point{{8192, 8192}, {4095, 4095}, {6143, 6143}} {
		source := image.NewGray(image.Rect(0, 0, size.X, size.Y))
		width, height := sentSize(size.X, size.Y)
		if got := allocated(func() { shrink(source, width, height) }); got > limit {
			t.Errorf("%v: %d MiB allocated", size, got>>20)
		}
	}
}

func TestShrinkQuality(t *testing.T) {
	// Single-pixel stripes on the left, then a hard edge from black to white.
	const width, height = 8190, 4000
	source := image.NewGray(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			value := uint8(0)
			if x < width/2 && x%2 == 0 || x >= width*3/4 {
				value = 255
			}
			source.SetGray(x, y, color.Gray{value})
		}
	}
	w, h := sentSize(width, height)
	sent := shrink(source, w, h)
	if got := sent.Bounds().Size(); got != image.Pt(2048, 1000) {
		t.Fatalf("size = %v", got)
	}
	at := func(x int) int { return int(sent.NRGBAAt(x, 500).R) }
	// Stripes that are too fine to keep become their average, without moire.
	for x := 8; x < 1000; x++ {
		if at(x) < 112 || at(x) > 144 {
			t.Fatalf("stripes at %d = %d", x, at(x))
		}
	}
	if at(1530) > 8 || at(1542) < 247 {
		t.Errorf("the edge is blurred: %d before, %d after", at(1530), at(1542))
	}
	if c := sent.NRGBAAt(2047, 999); c != (color.NRGBA{255, 255, 255, 255}) {
		t.Errorf("last pixel = %v", c)
	}
}
