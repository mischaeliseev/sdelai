FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY index.html style.css tasks.js server.mjs sync.js login.html login.js ./
ENV DATA_DIR=/data HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
