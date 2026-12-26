# GIF to Video

Open **Tools > Convert GIF to Video…** in IKeMaker, or select **GIF to Video** in a Stage, Screenpack, or Storyboard workspace to start with that entity as the attachment hint.

## Set up and preview

1. In desktop VS Code, install FFmpeg with its matching ffprobe executable in the same folder. If FFmpeg is outside your system PATH, set `ikemenZss.ffmpegPath` in **Settings** to the absolute path to the executable. FFmpeg must support GIF decoding and the encoder for your chosen format. The converter shows which formats the detected tools support.
2. Select **Choose GIF…**. Choose **WebM (VP9, engine)** for a video background or **MP4 (H.264, sharing)** for a file to share. Both outputs are silent and flatten transparency onto the chosen matte color. Choose **Nearest** to keep hard scaling edges or **Smooth** for interpolation, and choose a quality preset. Scaling is 25–200%. An odd result gets one matte pixel on the right or bottom as needed for even output dimensions. Both formats use 4:2:0 color subsampling, which can soften colored pixel-art edges.
3. Select **Generate Preview**. The side-by-side view shows FFmpeg's decode of the original GIF and frames decoded from the actual encoded candidate. Some GIF frames restore the logical background after display. Other viewers may render that background differently. Select **Play** or scrub **Time** to compare frames at GIF frame boundaries. Check the reviewed dimensions, effective and encoded durations, and the size of the video. Changing a setting requires a fresh preview.
4. Select **Save As…** after viewing the preview. Saving copies the verified video bytes. The source GIF stays intact. **Cancel conversion** stops a running preview without saving an output.

## Timing

The converter exports one cycle. **Use authored delays** preserves positive GIF delays, including 10 ms, and assigns 100 ms to zero or missing delays. **Use browser delay rule** also assigns 100 ms to 10 ms delays. **Uniform duration** uses the same chosen delay for each frame.

The default **100 fps** represents positive GIF centisecond delays exactly. **60 fps** rounds cumulative boundaries and gives every GIF frame at least one video tick, so a run of short frames can lengthen the video. The preview reports the change in duration and the maximum timing drift.

The GIF can be up to 32 MiB, with at most 600 authored frames and a canvas up to 1920 × 1080. The scaled and padded output must fit that canvas limit. One cycle is limited to 60 seconds and the saved video to 128 MiB. Large frame and canvas combinations also have decoded-pixel limits.

## Attach a saved WebM

In a trusted desktop project, choose **Review WebM attachment…** after saving. Select the exact Stage, Screenpack background family, or Storyboard scene. Review the file location, background placement, scale, layer, and loop choice before applying. When a Storyboard background is shared, review every affected scene. Use the background's **Loop** option for repeated in-game playback. The saved video still contains one cycle.

If you cancel attachment, the saved WebM remains available. Undo restores the reviewed definition when it still matches the attached version and keeps the WebM.

Opaque VP9 playback was verified on IKEMEN GO Windows Nightly `6a093924` in a startup storyboard, the Title screen, and a quick match. The Title and Stage videos looped, and pausing and resuming the match held and resumed the Stage video. In a separate quick match, **Play once** displayed the last frame and then cleared the video layer while the match continued. Launch your selected target to verify playback on your runtime.
