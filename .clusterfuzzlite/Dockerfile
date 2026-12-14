# Image in which ClusterFuzzLite builds and runs the fuzz targets (see build.sh). The base image is Google's, the same one
# OSS-Fuzz uses for JavaScript projects. Experimental: ClusterFuzzLite does not document JavaScript (see cflite.yml).
FROM gcr.io/oss-fuzz-base/base-builder-javascript:ubuntu-24-04
COPY . $SRC/das-forge
COPY .clusterfuzzlite/build.sh $SRC/
WORKDIR $SRC/das-forge
