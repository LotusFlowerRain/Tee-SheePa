# The optional server in a container:
#   docker build -t tee-sheepa .
#   docker run -d --restart unless-stopped -p 8080:8080 -v tee-sheepa:/data tee-sheepa
FROM node:24-alpine
WORKDIR /srv
# .dockerignore lets in only what the server needs. There is nothing to install or build.
COPY . .
RUN mkdir /data && chown node:node /data
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
VOLUME /data
EXPOSE 8080
USER node
HEALTHCHECK --interval=1m --timeout=5s --start-period=10s CMD wget -qO /dev/null "http://127.0.0.1:$PORT/api/hello"
# Not through npm, which would not pass on the signal to stop.
CMD ["node", "server/node.js"]
