#!/bin/sh
# Container entry point: run the pipeline, then serve the review page with its results.
set -u

cd /app/pipeline
if ! npm run --silent pipeline; then
  # Missing key, no PDFs, refused key... The page still starts, with the last results
  # available (their run date is shown), or the sample data.
  echo "The pipeline did not complete (see above). Serving the last results available."
fi

if [ -f /app/out/results.json ]; then
  cp /app/out/results.json /app/web/dist/results.json
fi

cd /app/web
echo "Review page: http://localhost:4173"
exec npx vite preview --host 0.0.0.0 --port 4173 --strictPort
