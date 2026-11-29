FROM --platform=$BUILDPLATFORM docker.io/library/node:26.4.0-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
ARG VITE_ECH_SERVER
RUN npm run build

FROM docker.io/library/nginx:1.30.8-alpine
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /src/dist /srv
USER 65532:65532
EXPOSE 8080
STOPSIGNAL SIGQUIT
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
