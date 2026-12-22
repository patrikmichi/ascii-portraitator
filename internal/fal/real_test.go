package fal_test

import (
	"image"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

// TestRealModels sends a photo to fal.ai with a real key, which costs money, so
// it runs only when PORTRAITATOR_FAL_PHOTO names one:
//
//	FAL_KEY=… PORTRAITATOR_FAL_PHOTO=/abs/photo.jpg go test -v -count=1 -run TestRealModels ./internal/fal
//
// It writes each mask next to the photo.
func TestRealModels(t *testing.T) {
	path := os.Getenv("PORTRAITATOR_FAL_PHOTO")
	if path == "" {
		t.Skip("set PORTRAITATOR_FAL_PHOTO and FAL_KEY to use fal.ai")
	}
	photo, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	client := fal.New(func() (string, error) { return os.Getenv("FAL_KEY"), nil })
	for _, endpoint := range []string{"fal-ai/birefnet/v2", "fal-ai/bria/background/remove", "fal-ai/imageutils/rembg"} {
		t.Run(endpoint, func(t *testing.T) {
			data, err := client.Mask(t.Context(), fal.Request{Image: photo, Endpoint: endpoint})
			if err != nil {
				t.Fatal(err)
			}
			name := strings.TrimSuffix(path, filepath.Ext(path)) + "-mask-" + strings.ReplaceAll(endpoint, "/", "-") + ".png"
			if err := os.WriteFile(name, data, 0o600); err != nil {
				t.Fatal(err)
			}
			mask := decode(t, data).(*image.Gray)
			var background, subject int
			for _, value := range mask.Pix {
				if value < 32 {
					background++
				} else if value > 224 {
					subject++
				}
			}
			share := func(n int) float64 { return 100 * float64(n) / float64(len(mask.Pix)) }
			t.Logf("%s: %.0f%% subject, %.0f%% background", name, share(subject), share(background))
			if share(subject) < 1 || share(background) < 1 {
				t.Error("the mask does not separate a subject from a background: look at it")
			}
		})
	}
}
