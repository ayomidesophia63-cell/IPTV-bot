FROM node:22-bookworm

WORKDIR /app

ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV NODE_ENV=production
ENV PORT=3000

# Install app dependencies and Playwright Chromium with system libs
COPY package*.json ./
RUN npm ci --omit=dev && npx playwright install --with-deps chromium

# Copy application source code
COPY . .

EXPOSE 3000

CMD ["npm", "start"]
