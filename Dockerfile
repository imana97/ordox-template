FROM node:22-alpine

# Install necessary build tools
RUN apk add --no-cache git bash

# Set working directory
WORKDIR /app

# Copy package files
COPY frontend/package*.json ./frontend/
COPY backend/package*.json ./backend/

# Install frontend dependencies
WORKDIR /app/frontend
RUN npm ci

# Install backend dependencies
WORKDIR /app/backend
RUN npm ci

# Copy application files
WORKDIR /app
COPY frontend/ ./frontend/
COPY backend/ ./backend/
COPY LICENSE ./LICENSE

# Build Expo app for production web
WORKDIR /app/frontend
ARG EXPO_PUBLIC_PARSE_APP_ID=ordox-app
RUN EXPO_OFFLINE=1 EXPO_PUBLIC_PARSE_APP_ID=$EXPO_PUBLIC_PARSE_APP_ID npx expo export --platform web

# Create template directories for volume initialization
# These will be used to populate empty volumes on first run
WORKDIR /app
RUN cp -a ./frontend ./frontend-template
RUN cp -a ./backend/cloud ./backend/cloud-template

# Expose ports
# 3000 - Express/Backend
# 19007 - Expo dev server (mapped to host port 19007 via Dokku)
EXPOSE 3000
EXPOSE 19007

# Set working directory to backend
WORKDIR /app/backend

# Environment variables
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

# Start the backend server (which will start Expo)
CMD ["node", "server.js"]

