# Bar Napoleone — reference video

Own video of Bar Napoleone (Carloforte), shot 2026-12-10, kept as source
material for modelling the bar and the traffic island in front of it.
Released under CC BY-SA 4.0 like every other file in `reference/`.

The video is stored base64-encoded in nine parts because binary files cannot
be pushed from the environment that uploaded it, and each push is size
limited. Reassemble the original MP4 (720x1280, HEVC, 57.8 s,
15,017,123 bytes) with:

```sh
cat "bar Napoleone.mp4.b64.part"* | base64 -d > "bar Napoleone.mp4"
```

SHA-256 of the reassembled `bar Napoleone.mp4`:
`ec5ce4822e50fd7cde847369f664df730560c44fc296f3fba6111e2dffa217ef`
