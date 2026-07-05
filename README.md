# 🎹 PianoFall

Ứng dụng web học piano theo phong cách **Synthesia**: mở file `.mid`, xem các nốt nhạc rơi xuống bàn phím piano và tập chơi bằng đàn keyboard MIDI thật.

## Tính năng

- **Đọc file MIDI (.mid/.midi)**: hỗ trợ format 0 và 1, tempo thay đổi giữa bài, nhiều track.
- **Hiển thị nốt rơi (falling notes)**: canvas 88 phím (A0–C8), mỗi track một màu, nốt đang vang sáng lên.
- **Kết nối đàn keyboard qua Web MIDI API**: cắm đàn qua USB là nhận tự động, hiển thị tên thiết bị, tự cập nhật khi rút/cắm.
- **Chế độ Tập (chờ phím)**: bài nhạc dừng lại ở mỗi nốt/hợp âm cho đến khi bạn nhấn đúng phím trên đàn; phím cần nhấn được tô đỏ trên bàn phím và hiện tên nốt trên màn hình.
- **Chế độ Nghe**: phát bài nhạc bằng synthesizer piano tích hợp (Web Audio, không cần file âm thanh).
- **Điều khiển**: play/pause (phím Space), tua bằng thanh trượt, đổi tốc độ 25%–150%, chỉnh âm lượng, bật/tắt từng track (ví dụ tắt tay trái để tập tay phải).
- **Không có đàn thật vẫn chơi được**:
  - Bàn phím máy tính: hàng `A S D F G H J K L` là phím trắng từ C4, `W E T Y U O P` là phím đen; `Z`/`X` đổi quãng tám.
  - Click/chạm trực tiếp vào bàn phím piano trên màn hình.
- **Kéo–thả file** `.mid` vào cửa sổ để mở nhanh, kèm bài demo *Für Elise* có sẵn.

## Chạy ứng dụng

```bash
npm install
npm run dev      # mở http://localhost:5173
```

Build bản production:

```bash
npm run build
npm run preview
```

## Lưu ý về Web MIDI

- Web MIDI API hoạt động trên **Chrome, Edge, Opera** (Safari/Firefox chưa hỗ trợ đầy đủ).
- Trang cần chạy trên `localhost` hoặc HTTPS thì trình duyệt mới cho phép truy cập thiết bị MIDI.
- Khi cắm đàn lần đầu, trình duyệt sẽ hỏi quyền truy cập thiết bị MIDI — hãy chọn **Allow**.

## Cấu trúc mã nguồn

| Đường dẫn | Vai trò |
|---|---|
| `src/midi/parser.ts` | Parser file `.mid` viết tay (header, track, tempo map, ghép note-on/off) |
| `src/core/player.ts` | Engine phát nhạc: playhead, tốc độ, tua, chế độ tập chờ phím |
| `src/audio/synth.ts` | Synthesizer piano đa âm bằng Web Audio |
| `src/render/renderer.ts` | Vẽ canvas: nốt rơi + bàn phím 88 phím |
| `src/input/midi-input.ts` | Kết nối đàn qua Web MIDI + bàn phím máy tính |
| `src/core/demo-song.ts` | Bài demo Für Elise tích hợp sẵn |
| `src/main.ts` | Gắn kết UI với engine |
