# Audio Prepender

A desktop tool that converts and prepends audio files into u-law WAV format (8kHz, mono, PCM mu-law) — the standard for phone systems, PBX platforms, and IVR prompts.

## Features

- **Prepend & merge** two audio files with a 1-second silence gap
- **Convert** any common audio format to u-law WAV, one file or a whole batch
- Supports WAV, MP3, OGG, FLAC, AAC, M4A, WMA, AIFF, and Opus input

## Download

Grab the latest release from [GitHub Releases](https://github.com/asrahmann/audioprependerv2/releases).

- **macOS:** `.dmg` or `.zip`
- **Windows:** Portable `.exe`

## Build from Source

Requires [Node.js](https://nodejs.org/) (v18+).

```bash
git clone https://github.com/asrahmann/audioprependerv2.git
cd audioprependerv2
npm install
```

Build for your platform:

```bash
# macOS
npm run build:mac

# Windows
npm run build:win
```

The build automatically copies the ffmpeg binary before packaging. Output goes to the `dist/` folder.

## Author

Ahmedur Rahman — [ahmedur.rahman@cloudcodelabs.com](mailto:ahmedur.rahman@cloudcodelabs.com)

## License

[MIT](LICENSE)
