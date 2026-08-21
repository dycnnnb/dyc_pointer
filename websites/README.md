# DYC Pointer Dashboard

A cyberpunk-themed control panel for DYC Pointer - AI-powered mouse assistant.

## Features

- 🎨 Cyberpunk/Neon aesthetic design
- 📊 Real-time analytics dashboard
- ⚙️ Comprehensive settings panel
- 🎯 Feature management
- 📱 Fully responsive (mobile, tablet, desktop)
- 🌙 Dark mode with neon glow effects
- ⚡ Built with React + Tailwind CSS 3

## Tech Stack

- **Framework**: React 18 with TypeScript
- **Styling**: Tailwind CSS 3
- **Charts**: Recharts
- **Animations**: Framer Motion
- **Icons**: Lucide React
- **Testing**: Vitest + Playwright
- **Deployment**: Cloudflare Pages

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn

### Installation

```bash
# Clone the repository
git clone https://github.com/your-repo/dyc-pointer-dashboard.git

# Navigate to project directory
cd dyc-pointer-dashboard

# Install dependencies
npm install

# Start development server
npm run dev
```

The app will be available at `http://localhost:3000`

## Available Scripts

```bash
# Development
npm run dev          # Start dev server

# Testing
npm run test         # Run unit tests
npm run test:ui      # Run tests with UI
npm run test:e2e     # Run E2E tests

# Build
npm run build        # Build for production
npm run preview      # Preview production build

# Deployment
./deploy.sh          # Deploy to Cloudflare Pages
```

## Project Structure

```
dyc-pointer-web/
├── src/
│   ├── components/      # Reusable UI components
│   │   ├── Layout.tsx
│   │   ├── CyberCard.tsx
│   │   ├── StatCard.tsx
│   │   ├── FeatureToggle.tsx
│   │   └── ActivityItem.tsx
│   ├── pages/           # Page components
│   │   ├── Dashboard.tsx
│   │   ├── Analytics.tsx
│   │   ├── Features.tsx
│   │   ├── Activity.tsx
│   │   └── Settings.tsx
│   ├── types/           # TypeScript types
│   ├── __tests__/       # Unit tests
│   ├── App.tsx
│   └── main.tsx
├── e2e/                 # End-to-end tests
├── public/
├── index.html
├── tailwind.config.js
├── vite.config.ts
└── package.json
```

## Cloudflare Zero Trust

This dashboard is designed to work with Cloudflare Zero Trust for secure access.

### Configuration

1. Create a service token in Cloudflare Zero Trust dashboard
2. Add the following environment variables:

```env
CF_ACCESS_CLIENT_ID=your-client-id
CF_ACCESS_CLIENT_SECRET=your-client-secret
```

3. Configure Access policies in Cloudflare Zero Trust

### Deployment

```bash
# Deploy to Cloudflare Pages
./deploy.sh
```

The dashboard will be available at: `https://dycproject.dpdns.org`

## Design System

### Colors

- **Cyber Cyan**: `#00fff2` - Primary accent
- **Cyber Purple**: `#b400ff` - Secondary accent
- **Cyber Pink**: `#ff00aa` - Tertiary accent
- **Cyber Dark**: `#0a0a0f` - Background

### Typography

- **Headers**: Space Grotesk
- **Code/Data**: JetBrains Mono

### Effects

- Neon glow shadows
- Scan line animation
- Glass morphism
- Holographic gradients

## License

MIT © DYC Project
