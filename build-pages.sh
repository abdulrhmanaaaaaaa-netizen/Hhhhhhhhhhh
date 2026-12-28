#!/bin/sh
# يبني dist من الملفات العامة فقط: لا SQL ولا توثيق ولا اختبارات.
set -e
rm -rf dist
mkdir -p dist/assets
cp index.html styles.css app.js config.js dist/
cp -r lib dist/lib
cp -r views dist/views
cp -r assets/. dist/assets/
cp _headers _routes.json dist/ 2>/dev/null || true
echo "dist جاهز"
