#!/bin/bash

# DYC Pointer Dashboard - Deployment Script
# For Cloudflare Pages with Zero Trust

set -e

echo "Starting deployment to Cloudflare Pages..."

# Step 1: Install dependencies
echo "Installing dependencies..."
npm install

# Step 2: Run tests
echo "Running unit tests..."
npm run test -- --run

# Step 3: Build the project
echo "Building production bundle..."
npm run build

# Step 4: Deploy to Cloudflare Pages
echo "Deploying to Cloudflare Pages..."
npx wrangler pages deploy dist --project-name=dyc-pointer-dashboard

echo "Deployment complete!"
echo "Your dashboard is live at: https://dycproject.dpdns.org"
