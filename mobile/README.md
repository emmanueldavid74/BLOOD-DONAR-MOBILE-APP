# BBDMS Mobile

Expo Go companion app for the existing PHP/MySQL Blood Bank and Donor Management System. It includes donor sign-in and registration, donor search and requests, donor profile and request history, plus an admin dashboard and donor/request/blood-group/contact management screens. Signed-in screens provide a hamburger menu for direct navigation to every screen available to that role, plus an in-app Back button and Android hardware/predictive-back support for visited screens. Android layouts respect system safe areas for edge-to-edge screens, the navigation bar uses dark icons against the app's light surface, and forms resize for the software keyboard.

## 1. Start the PHP backend

1. Start **Apache** and **MySQL** in the XAMPP Control Panel.
2. Confirm the existing website opens on the computer at `http://localhost/BBDMS-Project/bbdms/`.
3. In phpMyAdmin, select the existing `bbdms` database and import `../api/migrations/001_create_api_access_tokens.sql` once. This creates only the table used to store mobile session tokens; it does not alter donor or admin records.

## 2. Configure the phone-to-computer connection

The phone cannot use `localhost` to reach XAMPP on the computer.

1. Connect the phone and computer to the same Wi-Fi network.
2. Run `ipconfig` in Windows and find the computer's IPv4 address for that network adapter.
3. From this folder, copy `.env.example` to `.env.local`.
4. In `.env.local`, replace `YOUR_COMPUTER_LAN_IP` with that IPv4 address. For example:

   ```text
   EXPO_PUBLIC_API_URL=http://192.168.1.25/BBDMS-Project/bbdms/api
   ```

If Windows Firewall asks, allow Apache on the private network. Do not expose XAMPP or its database directly to the internet.

## 3. Start Expo Go

Install Node.js 22.13 or newer, then run these commands from this folder:

```powershell
npm install
npm start
```

Scan the Expo QR code with Expo Go. Keep the computer and phone on the same network. Update Expo Go if it asks for a compatible SDK.

## Notes

- The app uses the PHP API in `../api/` and does not connect directly to MySQL.
- Donors can open About Us and Why Become a Donor from the hamburger menu. These screens fetch the saved `tblpages` content from the shared website database whenever opened, so website page edits appear in the app.
- Forgot password verifies the registered email and mobile number for the selected donor/admin role, stores a hashed new password, and revokes existing mobile sessions. This matches the website's current recovery check; it does not send an email or SMS code.
- Donor search only returns active donors and does not expose donor phone numbers or email addresses publicly.
- The login and donor-search screens reuse the website's donation imagery; donor cards use the website's generic silhouette rather than exposing personal donor photos.
- Admin sign-in uses the existing `tbladmin` accounts.
- Admins set an initial password when adding a donor; the donor signs in with their email and can change that password from their profile.
- Safe-area handling and runtime navigation-bar styling work in Expo Go. The navigation-bar config plugin and Android predictive-back manifest setting apply to native builds; Expo Go itself cannot change its bundled native configuration.
- This project inherits the existing XAMPP database configuration. Use a protected database account and HTTPS before deploying beyond a trusted local development network.
