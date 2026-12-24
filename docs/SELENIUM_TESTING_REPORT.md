# SCTR'S PUNE INSTITUTE OF COMPUTER TECHNOLOGY
## AN AUTONOMOUS INSTITUTE
### DEPARTMENT OF COMPUTER ENGINEERING

---

# SELENIUM TESTING REPORT
## ON PROJECT BASED LEARNING

**SPA-EWS (Student Predictive Analytics - Early Warning System)**  
**Selenium WebDriver Automated Testing Report**

---

**Submitted By**  
Mayuresh Sarode (21274)
Saksham Gupta (21272)
Sanchari Dutta (21273)
Tia Shah (21276)  

**Class:** SE Computer Engineering | **Division:** SY 2

**UNDER THE GUIDANCE OF**  
DR. MUKTA TAKALIKAR  
Department of Computer Engineering  
DHANKAWADI, PUNE – 411043  

**ACADEMIC YEAR: 2025-26**

---

## Problem Statement:
Institutions often face challenges in tracking student performance, managing attendance, and identifying at-risk students early enough to provide intervention. Existing systems do not provide personalized predictive insights or centralized management for faculty and leadership.
This project aims to develop a comprehensive platform (SPA-EWS) that tracks attendance, CIE marks, and uses data analytics to calculate risk thresholds and provide an Early Warning System for students.

## 1. Introduction to Selenium Testing
### 1.1 What is Selenium?
Selenium is an open-source automation testing framework used to test web applications. It allows simulation of real user actions such as clicking buttons, entering data, scrolling, and navigation.

### 1.2 Why Selenium is used in this project
For the SPA-EWS platform, Selenium is used to:
* Automate login functionality for Role-Based Access Control (Admin, Faculty, Student).
* Verify dashboard loading and data visualization components.
* Test UI components and responsiveness.
* Capture screenshots for proof of execution.
* Validate user interactions across protected routes.

## 2. Objectives of Testing
**Primary Objectives**
* Verify Login Functionality and Role Tabs.
* Validate Dashboard Loading after Authentication.
* Test User Interface Components.
* Capture Screenshots for Verification.
* Validate Scroll Functionality on data-heavy pages.
* Ensure Navigation Works Properly.

**Secondary Objectives**
* Demonstrate Node.js and Selenium automation integration.
* Reduce manual testing effort.
* Provide visual proof using screenshots.

## 3. Tools and Technologies Used
The testing process uses a combination of modern tools and technologies tailored to the SPA-EWS stack.
**Selenium WebDriver** (via Node.js) is the main automation tool used to control the browser. **JavaScript/Node.js** is used as the scripting language due to its native compatibility with the project's frontend ecosystem. **Google Chrome** is used as the browser for execution.

The application itself is built using **React/Vite** for the frontend and **Node.js/Express** for the backend, utilizing a **Prisma/PostgreSQL** stack. These technologies together create a complete system where Selenium ensures that the user interface works correctly and securely.

## 4. Test Scenarios and Test Cases

| TC ID | Description | Steps | Expected | Actual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-01** | Login Page Load | Open login page (`/login`) | Page loads | Loaded | **PASS** |
| **TC-02** | Enter Credentials | Select Admin role, fill email & password | Fields accept input | Working | **PASS** |
| **TC-03** | Login Button Click | Click "Sign In" | Authenticate user | Done | **PASS** |
| **TC-04** | Dashboard Load | Wait for redirect to `/admin` | Dashboard visible | Visible | **PASS** |
| **TC-05** | Screenshot Capture | Take screenshots at key steps | Images saved | Saved | **PASS** |
| **TC-06** | Scroll Functionality | Scroll dashboard via JS script | Page scrolls down | Done | **PASS** |

*Table 1. Test Cases*

## 5. Sample Selenium Node.js Code
The Selenium script starts by launching the Chrome browser and opening the login page. It then waits for the page to load and locates the role tabs and input fields using CSS/XPath selectors.
After selecting the Admin role, it enters the email and password values and clicks the login button. Once the login is successful, the script waits for the dashboard URL (`/admin`) to load and captures a screenshot.
The script also performs scrolling using JavaScript commands (`window.scrollBy`) and captures another screenshot of the scrolled page.

## 6. Test Results Summary

| Metric | Value |
| :--- | :--- |
| Total Test Cases | 6 |
| Passed | 6 |
| Failed | 0 |
| Execution Time | ~8 sec |
| Browser | Chrome |
| Screenshots | 3 |

*Table 2. Summary Table*

---

## 7. Screenshots of Testing

### Login Page
![Login form filled with credentials](../selenium-tests/screenshots/01_login_page.png)
*Figure 1: Login form loaded successfully*

### Dashboard Page
![Dashboard loaded after successful login](../selenium-tests/screenshots/02_dashboard_loaded.png)
*Figure 2: Admin Dashboard loaded after successful authentication*

### Scrolled Page
![Page scrolled showing additional content](../selenium-tests/screenshots/03_dashboard_scrolled.png)
*Figure 3: Dashboard scrolled showing additional content and charts*

---

## 8. Conclusion
The Selenium testing of the **SPA-EWS (Student Predictive Analytics - Early Warning System)** was successfully completed.
All test cases passed without errors, confirming that:
* Role-based login functionality works correctly.
* The Admin Dashboard loads properly with appropriate data.
* UI interactions (clicking tabs, entering input) are functional.
* Scroll features work on large data views.
* Screenshots were successfully captured automatically.

The integration between the React frontend, Node backend, and authentication logic is functioning flawlessly under automated interaction.
