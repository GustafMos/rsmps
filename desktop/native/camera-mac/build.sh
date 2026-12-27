#!/bin/sh
# Builds the Mac camera helper (Intel and Apple silicon) into desktop/native/camera-mac/out. Needs Apple's command line tools.
set -eu
cd "$(dirname "$0")"
mkdir -p out
clang -O2 -fobjc-arc -Wall -Wextra -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 rsmps-camera.m -o out/rsmps-camera \
  -framework Foundation -framework Accelerate -framework CoreMedia -framework CoreMediaIO -framework CoreVideo
