from flask import Flask, request, jsonify
from flask_cors import CORS
import pickle
import pandas as pd
import os
from groq import Groq
from dotenv import load_dotenv
load_dotenv()

app = Flask(__name__)
CORS(app)  # Allow your Node.js backend to call this

print("Loading Enterprise AI V5 Pipeline (3-class)...")
# Load model and scaler on startup
with open("ews_model.pkl", "rb") as f:
    model = pickle.load(f)

with open("ews_scaler.pkl", "rb") as f:
    scaler = pickle.load(f)

# Hardcoded V4 Features (This is perfectly fine!)
FEATURES = [
    'OS_Attendance', 'OS_CIE', 'DBMS_Attendance', 'DBMS_CIE',
    'SE_Attendance', 'SE_CIE', 'MDM_Attendance', 'MDM_CIE',
    'Entrepreneurship_Attendance', 'Entrepreneurship_CIE',
    'ICSR_Attendance', 'ICSR_CIE', 'AMCAT_Logical', 'AMCAT_Quant',
    'AMCAT_Verbal', 'AMCAT_Domain', 'Active_Backlogs', 'Portal_Logins_Per_Month'
]

REVERSE_MAP = {0: "CRITICAL", 1: "WARNING", 2: "SAFE"}

# Initialize Groq client (optional - only if API key is provided)
client = None
groq_api_key = os.environ.get("GROQ_API_KEY")
if groq_api_key:
    client = Groq(api_key=groq_api_key)


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "model": "XGBoost EWS v6"})


@app.route("/predict", methods=["POST"])
def predict():
    data = request.json

    # 1. Map incoming data to our FEATURES list, defaulting to 0 if missing
    student_dict = {feature: data.get(feature, 0) for feature in FEATURES}
    student_df = pd.DataFrame([student_dict])

    # 2. Scale the data and predict
    student_scaled = scaler.transform(student_df)
    pred_class = model.predict(student_scaled)[0]
    pred_proba = model.predict_proba(student_scaled)[0]
    risk_label = REVERSE_MAP.get(pred_class, "SAFE")

    # Build probabilities dict dynamically based on model's actual classes
    # The model may have been trained with 2 or 3 classes
    model_classes = list(model.classes_)
    probabilities = {"CRITICAL": 0.0, "WARNING": 0.0, "SAFE": 0.0}
    for i, cls in enumerate(model_classes):
        label = REVERSE_MAP.get(cls, f"CLASS_{cls}")
        if label in probabilities:
            probabilities[label] = round(float(pred_proba[i]) * 100, 1)

    # 3. Generate LLM insight via Groq (if available)
    insight = None
    if not data.get("includeInsight", True):
        pass  # Risk level only: Groq calls are limited, so the backend asks for text separately
    elif client:
        try:
            # Calculate real averages from the actual feature data
            att_values = [v for k, v in data.items() if k.endswith('_Attendance') and v > 0]
            cie_values = [v for k, v in data.items() if k.endswith('_CIE') and v > 0]
            avg_att = sum(att_values) / len(att_values) if att_values else 0
            avg_cie = sum(cie_values) / len(cie_values) if cie_values else 0

            # Build per-subject breakdown from actual course details if available
            course_details = data.get("_courseDetails", [])
            subject_breakdown = ""
            if course_details:
                lines = [f"  - {c['name']}: {c['attendance']}% attendance, " + (f"{c['cie']}/100 CIE" if c.get('cie') is not None else "no CIE marks yet") for c in course_details]
                subject_breakdown = "Per-subject data:\n" + "\n".join(lines)
            else:
                # Fallback: build from feature slots
                slots = ['OS', 'DBMS', 'SE', 'MDM', 'Entrepreneurship', 'ICSR']
                lines = []
                for s in slots:
                    att = data.get(f'{s}_Attendance', 0)
                    cie = data.get(f'{s}_CIE', 0)
                    if att > 0 or cie > 0:
                        lines.append(f"  - Subject ({s} slot): {att}% attendance, {cie}/100 CIE")
                if lines:
                    subject_breakdown = "Per-subject data:\n" + "\n".join(lines)

            backlogs = int(data.get("Active_Backlogs", 0))

            # Build AMCAT section if scores available
            amcat_section = ""
            amcat_logical = data.get("AMCAT_Logical", 0)
            amcat_quant = data.get("AMCAT_Quant", 0)
            amcat_verbal = data.get("AMCAT_Verbal", 0)
            amcat_domain = data.get("AMCAT_Domain", 0)
            if amcat_logical > 0 or amcat_quant > 0:
                amcat_section = f"""
AMCAT Aptitude Scores:
  - Logical: {amcat_logical:.1f}/100, Quantitative: {amcat_quant:.1f}/100
  - Verbal: {amcat_verbal:.1f}/100, Domain: {amcat_domain:.1f}/100"""

            # LMS engagement
            portal_logins = data.get("Portal_Logins_Per_Month", 0)
            lms_section = f"\nLMS Engagement: {portal_logins} portal logins/month" if portal_logins > 0 else ""

            prompt = f"""You are an academic analytics system generating a data-driven insight for a faculty mentor reviewing one student. Refer to them as "the student".

Student Overview:
- Average Attendance: {avg_att:.1f}%
- Average CIE Marks: {avg_cie:.1f}/100
- Active Backlogs: {backlogs}
- Risk Level: {risk_label} (CRITICAL prob: {probabilities['CRITICAL']}%, WARNING: {probabilities['WARNING']}%, SAFE: {probabilities['SAFE']}%)

{subject_breakdown}
{amcat_section}
{lms_section}

Write a concise analytical summary (3-4 sentences, under 80 words) that:
1. States the overall academic standing with specific numbers
2. Identifies the weakest subject(s) by name with data
3. Notes any positive trends or strong subjects
4. If AMCAT data is available, briefly mention aptitude strengths/weaknesses

Do NOT use first person ("I", "me"). Write in third-person analytical style. Reference actual subject names and numbers."""

            resp = client.chat.completions.create(
                model="llama-3.3-70b-versatile",
                messages=[{"role": "user", "content": prompt}],
                max_tokens=200, temperature=0.5
            )
            insight = resp.choices[0].message.content.strip()
        except Exception:
            # Full details go to the server log only; the insight is stored and shown to users
            app.logger.exception("Groq insight generation failed")
            insight = "Insight unavailable."
    else:
        insight = "AI insights require GROQ_API_KEY to be configured."

    return jsonify({
        "riskLevel": risk_label,
        "riskScore": round(float(pred_proba[list(model_classes).index(pred_class)]) * 100, 1),
        "probabilities": probabilities,
        "insight": insight,
        "model": "XGBoost v5"
    })


if __name__ == "__main__":
    print("Starting SPA-EWS ML API on port 5001")
    # Debug mode allows running code from the browser, so it must be switched on explicitly.
    # Set ML_HOST=0.0.0.0 only if the backend runs on another machine or container.
    app.run(
        host=os.environ.get("ML_HOST", "127.0.0.1"),
        port=5001,
        debug=os.environ.get("FLASK_DEBUG") == "1",
    )