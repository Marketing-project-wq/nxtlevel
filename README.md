# Next Level Indonesia

Company website: one static page, `public/index.html` (English and Indonesian).

The Dockerfile serves `public/` with nginx on `$PORT` (default 8080).

    docker build -t nxtlevel . && docker run -p 8080:8080 nxtlevel
