"""
Retrain XGBoost EWS Model v5 — 3-class classification (CRITICAL, WARNING, SAFE)

The v4 model only had 2 classes. This script:
1. Loads the existing v4 training data
2. Generates realistic SAFE-class samples 
3. Retrains with balanced 3-class XGBoost
4. Saves as ews_model.pkl and ews_scaler.pkl (overwrites v4)
"""

import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier
import pickle
import os

FEATURES = [
    'OS_Attendance', 'OS_CIE', 'DBMS_Attendance', 'DBMS_CIE',
    'SE_Attendance', 'SE_CIE', 'MDM_Attendance', 'MDM_CIE',
    'Entrepreneurship_Attendance', 'Entrepreneurship_CIE',
    'ICSR_Attendance', 'ICSR_CIE',
    'AMCAT_Logical', 'AMCAT_Quant', 'AMCAT_Verbal', 'AMCAT_Domain',
    'Active_Backlogs', 'Portal_Logins_Per_Month'
]

LABEL_MAP = {"CRITICAL": 0, "WARNING": 1, "SAFE": 2}

def generate_safe_samples(n=400):
    """Generate realistic SAFE student data with good attendance and marks."""
    np.random.seed(42)
    data = []
    for _ in range(n):
        row = {}
        # Good attendance: 75-98%
        for subj in ['OS', 'DBMS', 'SE', 'MDM', 'Entrepreneurship', 'ICSR']:
            row[f'{subj}_Attendance'] = np.random.randint(75, 99)
            row[f'{subj}_CIE'] = np.random.randint(45, 95)  # Good CIE (normalized 0-100)
        
        # Good AMCAT scores
        row['AMCAT_Logical'] = np.random.uniform(55, 95)
        row['AMCAT_Quant'] = np.random.uniform(50, 95)
        row['AMCAT_Verbal'] = np.random.uniform(55, 95)
        row['AMCAT_Domain'] = np.random.uniform(50, 90)
        
        # No backlogs, active engagement
        row['Active_Backlogs'] = 0
        row['Portal_Logins_Per_Month'] = np.random.randint(8, 20)
        
        row['Risk_Level'] = 'SAFE'
        data.append(row)
    
    return pd.DataFrame(data)


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    csv_path = os.path.join(script_dir, "spa_ews_historical_data_v4.csv")
    
    print("=" * 60)
    print("SPA-EWS XGBoost Model v5 — 3-Class Retraining")
    print("=" * 60)
    
    # Load existing v4 data (CRITICAL + WARNING only)
    df_v4 = pd.read_csv(csv_path)
    print(f"\n📊 Existing v4 data: {len(df_v4)} rows")
    print(f"   Class distribution: {dict(df_v4['Risk_Level'].value_counts())}")
    
    # Generate SAFE class samples
    df_safe = generate_safe_samples(400)
    print(f"\n🔧 Generated {len(df_safe)} SAFE samples")
    
    # Combine
    df = pd.concat([df_v4, df_safe], ignore_index=True)
    df = df.sample(frac=1, random_state=42).reset_index(drop=True)  # shuffle
    
    print(f"\n📊 Combined dataset: {len(df)} rows")
    print(f"   Class distribution:")
    for cls, count in df['Risk_Level'].value_counts().items():
        print(f"     {cls}: {count} ({count/len(df)*100:.1f}%)")
    
    # Prepare features and labels
    X = df[FEATURES].values
    y = df['Risk_Level'].map(LABEL_MAP).values
    
    # Split
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )
    
    # Scale
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)
    
    # Train XGBoost with 3 classes
    model = XGBClassifier(
        n_estimators=200,
        max_depth=6,
        learning_rate=0.1,
        objective='multi:softprob',
        num_class=3,
        eval_metric='mlogloss',
        random_state=42,
        use_label_encoder=False
    )
    
    print("\n🏋️ Training XGBoost v5...")
    model.fit(X_train_scaled, y_train)
    
    # Evaluate
    from sklearn.metrics import classification_report
    y_pred = model.predict(X_test_scaled)
    
    REVERSE_MAP = {0: "CRITICAL", 1: "WARNING", 2: "SAFE"}
    y_test_labels = [REVERSE_MAP[y] for y in y_test]
    y_pred_labels = [REVERSE_MAP[y] for y in y_pred]
    
    print("\n📊 Classification Report:")
    print(classification_report(y_test_labels, y_pred_labels))
    
    # Verify 3 classes
    print(f"   Model classes: {list(model.classes_)}")
    print(f"   Number of classes: {len(model.classes_)}")
    
    # Save model and scaler
    model_path = os.path.join(script_dir, "ews_model.pkl")
    scaler_path = os.path.join(script_dir, "ews_scaler.pkl")
    
    # Backup old models
    if os.path.exists(model_path):
        backup_model = os.path.join(script_dir, "ews_model_v4_backup.pkl")
        os.rename(model_path, backup_model)
        print(f"\n💾 Backed up old model → {backup_model}")
    
    if os.path.exists(scaler_path):
        backup_scaler = os.path.join(script_dir, "ews_scaler_v4_backup.pkl")
        os.rename(scaler_path, backup_scaler)
        print(f"💾 Backed up old scaler → {backup_scaler}")
    
    pickle.dump(model, open(model_path, "wb"))
    pickle.dump(scaler, open(scaler_path, "wb"))
    
    # Save combined training data
    v5_csv = os.path.join(script_dir, "spa_ews_historical_data_v5.csv")
    df.to_csv(v5_csv, index=False)
    
    print(f"\n✅ Saved new model → {model_path}")
    print(f"✅ Saved new scaler → {scaler_path}")
    print(f"✅ Saved v5 training data → {v5_csv}")
    
    # Quick test
    print("\n🧪 Quick test prediction:")
    test_safe = np.array([[85, 70, 90, 75, 88, 65, 80, 60, 85, 70, 90, 80, 70, 65, 75, 60, 0, 12]])
    test_critical = np.array([[40, 20, 35, 15, 50, 25, 45, 20, 30, 10, 55, 30, 30, 25, 35, 20, 3, 2]])
    
    test_safe_scaled = scaler.transform(test_safe)
    test_critical_scaled = scaler.transform(test_critical)
    
    safe_pred = model.predict(test_safe_scaled)[0]
    safe_proba = model.predict_proba(test_safe_scaled)[0]
    critical_pred = model.predict(test_critical_scaled)[0]
    critical_proba = model.predict_proba(test_critical_scaled)[0]
    
    print(f"   Good student  → {REVERSE_MAP[safe_pred]} (proba: C={safe_proba[0]:.2f}, W={safe_proba[1]:.2f}, S={safe_proba[2]:.2f})")
    print(f"   At-risk student → {REVERSE_MAP[critical_pred]} (proba: C={critical_proba[0]:.2f}, W={critical_proba[1]:.2f}, S={critical_proba[2]:.2f})")
    
    print("\n" + "=" * 60)
    print("✅ RETRAINING COMPLETE — Restart Flask to load v5 model")
    print("=" * 60)


if __name__ == "__main__":
    main()
