FROM node:22-slim
WORKDIR /app
ENV PORT=8080 NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev
COPY db.js auth.js util.js views.js server.js ./
COPY public ./public
EXPOSE 8080
CMD ["node", "server.js"]
