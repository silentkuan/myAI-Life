FROM node:22-alpine
RUN apk add --no-cache curl
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY index.js marketVerify.js auth.js access.js inflation.js ./
EXPOSE 3001
CMD ["node", "index.js"]
