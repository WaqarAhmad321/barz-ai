---
status: accepted
date: 2026-11-26
---
# sharp for avatar images

## Context and problem

Artists upload profile pictures from phones. Raw uploads can be huge, can hide a non-image payload behind an image header, and carry EXIF metadata such as GPS location.

## Decision outcome

The profile module re-encodes every avatar with sharp: decode, strip all metadata, resize to the sizes the app shows, and write WebP. The original upload is discarded once the re-encode succeeds.

### Consequences

- Good: no location leaks, small files, and only pixels we produced are ever served.
- Bad: a native dependency (prebuilt binaries for Linux x64 and arm64) in the server image.
