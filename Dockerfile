FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY server.cjs app.js network.js tracking.js signin.js operations.js index.html public.html admin.html partner.html signin.html ./
COPY base.css field.css public.css admin.css ./
ENV HOST=0.0.0.0
ENV PORT=10000
ENV COOKIE_SECURE=1
ENV SAHAYAK_DATA=/var/data
EXPOSE 10000
CMD ["node","server.cjs"]
