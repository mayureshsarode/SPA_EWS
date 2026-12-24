const { Builder, By, until } = require('selenium-webdriver');
const fs = require('fs');
const path = require('path');

// Ensure screenshots directory exists
const screenshotsDir = path.join(__dirname, 'screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir);
}

// Utility to save screenshot
async function takeScreenshot(driver, filename) {
  const image = await driver.takeScreenshot();
  fs.writeFileSync(path.join(screenshotsDir, filename), image, 'base64');
  console.log(`📸 Screenshot saved: ${filename}`);
}

async function runTests() {
  // Initialize Chrome Driver
  let driver = await new Builder().forBrowser('chrome').build();
  
  try {
    console.log("Starting Selenium Tests for SPA-EWS...");

    // ==========================================
    // TC-01: Login Page Load
    // ==========================================
    console.log("\n[TC-01] Opening Login Page...");
    await driver.get('http://localhost:5173/login');
    
    // Wait for the email input field to load to confirm page load
    const emailInput = await driver.wait(until.elementLocated(By.css('input[type="email"]')), 5000);
    console.log("✅ [TC-01] PASS: Login page loaded successfully.");

    // TC-05: Capture Login Screenshot
    await takeScreenshot(driver, '01_login_page.png');

    // ==========================================
    // TC-02: Enter Credentials
    // ==========================================
    console.log("\n[TC-02] Entering Credentials...");
    
    // Select the "admin" role tab first
    const adminTab = await driver.findElement(By.xpath("//button[contains(., 'admin')]"));
    await adminTab.click();
    console.log("Selected Admin role tab.");

    const passwordInput = await driver.findElement(By.css('input[type="password"]'));
    
    await emailInput.sendKeys('system.admin@spa-ews.edu.in');
    await passwordInput.sendKeys('spaews123');
    console.log("✅ [TC-02] PASS: Credentials entered.");

    // ==========================================
    // TC-03: Login Button Click
    // ==========================================
    console.log("\n[TC-03] Clicking Login Button...");
    const loginButton = await driver.findElement(By.css('button[type="submit"]'));
    await loginButton.click();
    console.log("✅ [TC-03] PASS: Login button clicked.");

    // ==========================================
    // TC-04: Dashboard Load
    // ==========================================
    console.log("\n[TC-04] Waiting for Dashboard to load...");
    // Wait for URL to change to /admin indicating successful login and dashboard load
    await driver.wait(until.urlContains('/admin'), 10000);
    
    // Wait an extra second for UI animations to settle
    await driver.sleep(1000);
    console.log("✅ [TC-04] PASS: Dashboard loaded successfully.");

    // TC-05: Capture Dashboard Screenshot
    await takeScreenshot(driver, '02_dashboard_loaded.png');

    // ==========================================
    // TC-06: Scroll Functionality
    // ==========================================
    console.log("\n[TC-06] Scrolling the page...");
    // Execute JavaScript to scroll down
    await driver.executeScript('window.scrollBy(0, 500);');
    
    // Wait a moment for scroll to complete visually
    await driver.sleep(1000);
    console.log("✅ [TC-06] PASS: Page scrolled successfully.");

    // TC-05: Capture Scrolled Screenshot
    await takeScreenshot(driver, '03_dashboard_scrolled.png');

    console.log("\n🎉 All tests completed successfully!");

  } catch (error) {
    console.error("\n❌ Test Failed:");
    console.error(error);
  } finally {
    // Clean up and close the browser
    console.log("\nClosing browser...");
    await driver.quit();
  }
}

runTests();
