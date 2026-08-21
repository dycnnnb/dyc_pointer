# DYC Pointer Dashboard - Deployment Guide

## Cloudflare Pages Deployment with Zero Trust

### Prerequisites

1. **Cloudflare Account** with Pages enabled
2. **Cloudflare Zero Trust** configured
3. **Node.js 18+** installed

### Step 1: Configure Cloudflare Zero Trust

1. Go to Cloudflare Zero Trust Dashboard
2. Create a Service Token:
   - Navigate to **Access > Service Auth > Service Tokens**
   - Click **Create Service Token**
   - Copy the **Client ID** and **Client Secret**

3. Configure Access Policies:
   - Navigate to **Access > Applications**
   - Add a new application for your domain
   - Set the policy to use the service token

### Step 2: Set Environment Variables

Create a `.env` file in the project root:

```env
CF_ACCESS_CLIENT_ID=your-client-id
CF_ACCESS_CLIENT_SECRET=your-client-secret
```

### Step 3: Deploy to Cloudflare Pages

#### Option A: Manual Deployment

```bash
# Install dependencies
npm install

# Run tests
npm run test -- --run

# Build for production
npm run build

# Deploy using Wrangler
npx wrangler pages deploy dist --project-name=dyc-pointer-dashboard
```

#### Option B: Automated Deployment

```bash
# Make the deploy script executable (Linux/Mac)
chmod +x deploy.sh

# Run deployment
./deploy.sh
```

#### Option C: Git Integration

1. Push your code to GitHub/GitLab
2. In Cloudflare Pages, connect your repository
3. Set build configuration:
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Node.js version**: 18

### Step 4: Configure Custom Domain

1. In Cloudflare Pages dashboard, go to your project
2. Navigate to **Custom domains**
3. Add `dycproject.dpdns.org`
4. Update DNS records as instructed

### Step 5: Enable Zero Trust Protection

1. In Cloudflare Zero Trust, go to **Access > Applications**
2. Add a new application for `dycproject.dpdns.org`
3. Configure the policy:
   - **Application domain**: `dycproject.dpdns.org`
   - **Policy name**: DYC Pointer Dashboard
   - **Action**: Allow
   - **Include**: Service token (select your token)

### Step 6: Verify Deployment

1. Visit `https://dycproject.dpdns.org`
2. You should be prompted for authentication
3. Once authenticated, the dashboard should load

## Local Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# The app will be available at http://localhost:3000
```

## Testing

```bash
# Run unit tests
npm run test -- --run

# Run tests with UI
npm run test:ui

# Run E2E tests (requires Playwright)
npx playwright install
npm run test:e2e
```

## Build Optimization

The current build is ~732KB. To optimize:

1. **Code Splitting**: Use React.lazy() for route-based splitting
2. **Tree Shaking**: Ensure all imports are tree-shakeable
3. **Compression**: Cloudflare automatically compresses assets

## Troubleshooting

### Build Fails

```bash
# Clear node_modules and reinstall
rm -rf node_modules
npm install

# Clear cache
npm cache clean --force
```

### Deployment Fails

1. Check Wrangler is installed: `npx wrangler --version`
2. Verify Cloudflare credentials
3. Check the deployment logs in Cloudflare dashboard

### Zero Trust Issues

1. Verify the service token is valid
2. Check the Access policy includes the correct domain
3. Ensure the token hasn't expired

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `CF_ACCESS_CLIENT_ID` | Cloudflare Access Client ID | Yes |
| `CF_ACCESS_CLIENT_SECRET` | Cloudflare Access Client Secret | Yes |
| `VITE_APP_NAME` | Application name | No |
| `VITE_API_URL` | Backend API URL | No |

## Security Notes

- Never commit `.env` files to version control
- Rotate service tokens periodically
- Monitor access logs in Cloudflare Zero Trust dashboard
- Enable audit logging for compliance

## Support

For issues with:
- **Cloudflare Pages**: Check [Cloudflare Documentation](https://developers.cloudflare.com/pages/)
- **Zero Trust**: Check [Zero Trust Documentation](https://developers.cloudflare.com/cloudflare-one/)
- **Application**: Open an issue on the GitHub repository
