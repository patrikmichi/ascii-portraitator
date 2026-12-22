package fal

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // custom endpoints may answer with WebP
)

const (
	// The photo is sent inside the request, so it is kept small.
	sendSide = 2048
	// The pixels of the largest project photo.
	maxPixels = 8192 * 8192
	// Decoders need memory for each row, so a long thin image is as costly as a
	// huge one while having few pixels.
	maxSide = 16384
)

func oversized(config image.Config) bool {
	return max(config.Width, config.Height) > maxSide || int64(config.Width)*int64(config.Height) > maxPixels
}

type prepared struct {
	dataURI string
	// The size of the photo as displayed, which the mask must have.
	width, height int
}

// prepare turns the photo upright and scales it down for sending. Encoding it
// anew also leaves out its metadata, such as the place it was taken.
func prepare(data []byte) (prepared, error) {
	unreadable := fail(http.StatusBadRequest, "The image must be a PNG or JPEG file.")
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || format != "png" && format != "jpeg" {
		return prepared{}, unreadable
	}
	if oversized(config) {
		return prepared{}, fail(http.StatusRequestEntityTooLarge,
			"The photo may have %d megapixels and %d pixels on a side at most.", maxPixels/1_000_000, maxSide)
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return prepared{}, unreadable
	}

	width, height := config.Width, config.Height
	sentWidth, sentHeight := sentSize(width, height)
	sent := shrink(source, sentWidth, sentHeight)
	if format == "jpeg" {
		// Browsers show a JPEG as its orientation says, and so must the mask.
		turn := orientation(data)
		sent = upright(sent, turn)
		if turn >= 5 {
			width, height = height, width
		}
	}

	var encoded bytes.Buffer
	mime := "image/jpeg"
	if sent.Opaque() {
		err = jpeg.Encode(&encoded, sent, &jpeg.Options{Quality: 92})
	} else {
		mime = "image/png"
		err = png.Encode(&encoded, sent)
	}
	if err != nil {
		return prepared{}, err
	}
	uri := "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(encoded.Bytes())
	return prepared{dataURI: uri, width: width, height: height}, nil
}

// sentSize is the size a photo is sent at.
func sentSize(width, height int) (int, int) {
	if longest := max(width, height); longest > sendSide {
		return max(1, (width*sendSide+longest/2)/longest), max(1, (height*sendSide+longest/2)/longest)
	}
	return width, height
}

// shrink copies source into an image of the given size, which is not larger.
func shrink(source image.Image, width, height int) *image.NRGBA {
	sent := image.NewNRGBA(image.Rect(0, 0, width, height))
	// Smooth scaling needs memory for every row it reads times every column it
	// writes. Averaging whole blocks first leaves it less than twice as many rows.
	if factor := max(source.Bounds().Dx(), source.Bounds().Dy()) / max(width, height); factor > 1 {
		source = average(source, factor)
	}
	bounds := source.Bounds()
	if bounds.Dx() == width && bounds.Dy() == height {
		draw.Draw(sent, sent.Bounds(), source, bounds.Min, draw.Src)
	} else {
		draw.CatmullRom.Scale(sent, sent.Bounds(), source, bounds, draw.Src, nil)
	}
	return sent
}

// average reduces source by the mean of each factor x factor block, fewer at
// the far edges. It converts one row of blocks at a time, to need little memory
// beyond its result. The values are premultiplied, so clear pixels add no color.
func average(source image.Image, factor int) *image.RGBA {
	bounds := source.Bounds()
	reduced := image.NewRGBA(image.Rect(0, 0, (bounds.Dx()+factor-1)/factor, (bounds.Dy()+factor-1)/factor))
	band := image.NewRGBA(image.Rect(0, 0, bounds.Dx(), factor))
	for y := range reduced.Rect.Dy() {
		rows := min(factor, bounds.Dy()-y*factor)
		draw.Draw(band, image.Rect(0, 0, bounds.Dx(), rows), source, image.Pt(bounds.Min.X, bounds.Min.Y+y*factor), draw.Src)
		for x := range reduced.Rect.Dx() {
			columns := min(factor, bounds.Dx()-x*factor)
			var sum [4]int
			for row := range rows {
				at := row*band.Stride + x*factor*4
				for i, value := range band.Pix[at : at+columns*4] {
					sum[i%4] += int(value)
				}
			}
			count := rows * columns
			for i, total := range sum {
				reduced.Pix[y*reduced.Stride+x*4+i] = uint8((total + count/2) / count)
			}
		}
	}
	return reduced
}

// orientation returns the Exif orientation of a JPEG file, 1 to 8.
func orientation(data []byte) int {
	// Segments follow the start marker until the image data begins.
	for at := 2; at+4 <= len(data) && data[at] == 0xFF; {
		marker := data[at+1]
		if marker == 0xFF { // fill byte
			at++
			continue
		}
		length := int(binary.BigEndian.Uint16(data[at+2:]))
		if marker == 0xDA || length < 2 || at+2+length > len(data) {
			break
		}
		if segment, ok := bytes.CutPrefix(data[at+4:at+2+length], []byte("Exif\x00\x00")); ok && marker == 0xE1 {
			return exifOrientation(segment)
		}
		at += 2 + length
	}
	return 1
}

func exifOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var order binary.ByteOrder = binary.BigEndian
	if tiff[0] == 'I' {
		order = binary.LittleEndian
	}
	directory := int64(order.Uint32(tiff[4:]))
	if directory+2 > int64(len(tiff)) {
		return 1
	}
	entries := int(order.Uint16(tiff[directory:]))
	for i := range entries {
		entry := directory + 2 + int64(i)*12
		if entry+12 > int64(len(tiff)) {
			break
		}
		if order.Uint16(tiff[entry:]) == 0x0112 {
			if value := int(order.Uint16(tiff[entry+8:])); value >= 1 && value <= 8 {
				return value
			}
			break
		}
	}
	return 1
}

// upright applies an Exif orientation.
func upright(source *image.NRGBA, orientation int) *image.NRGBA {
	if orientation == 1 {
		return source
	}
	w, h := source.Bounds().Dx(), source.Bounds().Dy()
	width, height := w, h
	if orientation >= 5 {
		width, height = h, w
	}
	turned := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			var from image.Point
			switch orientation {
			case 2:
				from = image.Pt(w-1-x, y)
			case 3:
				from = image.Pt(w-1-x, h-1-y)
			case 4:
				from = image.Pt(x, h-1-y)
			case 5:
				from = image.Pt(y, x)
			case 6:
				from = image.Pt(y, h-1-x)
			case 7:
				from = image.Pt(w-1-y, h-1-x)
			case 8:
				from = image.Pt(w-1-y, x)
			}
			turned.SetNRGBA(x, y, source.NRGBAAt(from.X, from.Y))
		}
	}
	return turned
}

// grayMask turns a result into a grayscale PNG of the given size: the alpha of a
// cutout, or the brightness of a mask.
func grayMask(data []byte, output Output, width, height int) ([]byte, error) {
	unreadable := fail(http.StatusBadGateway, "The result from fal.ai is not a readable image.")
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || oversized(config) {
		return nil, unreadable
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, unreadable
	}
	if output == Cutout {
		if opaque, ok := source.(interface{ Opaque() bool }); ok && opaque.Opaque() {
			return nil, fail(http.StatusBadGateway, "fal.ai returned an image without transparency, not a cutout.")
		}
	}

	bounds := source.Bounds()
	mask := image.NewGray(image.Rect(0, 0, bounds.Dx(), bounds.Dy()))
	if output == Mask {
		// Transparent counts as black.
		draw.Draw(mask, mask.Bounds(), source, bounds.Min, draw.Src)
	} else {
		for y := range bounds.Dy() {
			for x := range bounds.Dx() {
				_, _, _, alpha := source.At(bounds.Min.X+x, bounds.Min.Y+y).RGBA()
				mask.Pix[y*mask.Stride+x] = uint8(alpha >> 8)
			}
		}
	}
	if mask.Bounds().Dx() != width || mask.Bounds().Dy() != height {
		scaled := image.NewGray(image.Rect(0, 0, width, height))
		draw.ApproxBiLinear.Scale(scaled, scaled.Bounds(), mask, mask.Bounds(), draw.Src, nil)
		mask = scaled
	}
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, mask); err != nil {
		return nil, err
	}
	return encoded.Bytes(), nil
}
