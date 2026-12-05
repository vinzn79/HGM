// Test catalogue: categories, standard units, unit conversions and standard reference ranges.
//
// Standard ranges follow widely used adult guidelines (ADA for glucose/HbA1c, NCEP ATP III for
// lipids, WHO for haemoglobin, Endocrine Society for Vitamin D, KDIGO for eGFR) and common
// adult laboratory reference intervals. They are for tracking trends, not for diagnosis.
//
// Field guide:
//   std      standard unit every value is converted to
//   units    normalised unit -> factor (multiply) or function, to convert into `std`
//   normal   [low, high] normal range in std unit (null = no limit); or {m:[..], f:[..]} by sex
//   bLo/bHi  borderline zone: values between bLo and low (or high and bHi) are "borderline"
//   critLo/critHi  values beyond these need prompt medical attention
//   better   'lower' | 'higher' | 'range' — which direction counts as improvement
//   method   true if results depend on the lab's test method (cross-lab comparison is approximate)
//   plaus    [min, max] plausible values in std unit — outside this, the unit was probably misread

export const CATEGORIES = [
  { key: 'diabetes', name: 'Diabetes', icon: '🩸', doctor: 'a diabetologist or endocrinologist' },
  { key: 'lipids', name: 'Cholesterol & Lipids', icon: '🫀', doctor: 'a physician or cardiologist' },
  { key: 'liver', name: 'Liver', icon: '🟤', doctor: 'a physician or gastroenterologist' },
  { key: 'kidney', name: 'Kidney & Electrolytes', icon: '💧', doctor: 'a physician or nephrologist' },
  { key: 'thyroid', name: 'Thyroid', icon: '🦋', doctor: 'an endocrinologist' },
  { key: 'cbc', name: 'Blood Count (CBC)', icon: '🔬', doctor: 'a physician or haematologist' },
  { key: 'vitamins', name: 'Vitamins & Minerals', icon: '☀️', doctor: 'a general physician' },
  { key: 'other', name: 'Other Tests', icon: '📋', doctor: 'your doctor' },
];

const MGDL_GLU = { 'mg/dl': 1, 'mmol/l': 18.016 };
const CHOL = { 'mg/dl': 1, 'mmol/l': 38.67 };
const ENZ = { 'u/l': 1, 'ukat/l': 60 };
const COUNT_K = { 'k/ul': 1, '/ul': 0.001 };
const GDL = { 'g/dl': 1, 'g/l': 0.1 };

export const TESTS = [
  // ---------- Diabetes ----------
  { key: 'glucose_fasting', cat: 'diabetes', name: 'Fasting Blood Sugar', std: 'mg/dL', units: MGDL_GLU,
    aliases: ['fbs', 'fasting glucose', 'glucose fasting', 'fasting plasma glucose', 'fpg', 'blood sugar fasting'],
    normal: [70, 99], bHi: 125, critLo: 54, critHi: 300, better: 'range', plaus: [20, 700],
    guide: { high: 'Fasting sugar is in the diabetes range. Discuss with a doctor; diet, activity and medicines may be needed.',
      borderline: 'Fasting sugar is in the prediabetes range (100–125). Regular exercise, fewer refined carbs and sugary drinks, and weight control help.',
      low: 'Fasting sugar is low. If you have shakiness, sweating or confusion, eat something with sugar and speak to a doctor, especially if you take diabetes medicines.' } },
  { key: 'glucose_pp', cat: 'diabetes', name: 'Post-meal Blood Sugar (PP)', std: 'mg/dL', units: MGDL_GLU,
    aliases: ['ppbs', 'post prandial', 'postprandial glucose', '2 hr glucose', 'pp glucose', 'glucose pp'],
    normal: [70, 139], bHi: 199, critLo: 54, critHi: 350, better: 'range', plaus: [20, 800],
    guide: { high: 'Post-meal sugar is in the diabetes range. Discuss with a doctor.',
      borderline: 'Post-meal sugar is raised (140–199). Smaller carb portions, a short walk after meals and regular activity help.',
      low: 'Post-meal sugar is low. Speak to a doctor if this repeats.' } },
  { key: 'glucose_random', cat: 'diabetes', name: 'Random Blood Sugar', std: 'mg/dL', units: MGDL_GLU,
    aliases: ['rbs', 'random glucose', 'glucose random'],
    normal: [70, 139], bHi: 199, critLo: 54, critHi: 350, better: 'range', plaus: [20, 800],
    guide: { high: 'Random sugar of 200 or more suggests diabetes. Confirm with fasting sugar and HbA1c.',
      borderline: 'Random sugar is somewhat raised. A fasting sugar and HbA1c test will give a clearer picture.',
      low: 'Random sugar is low. Speak to a doctor if this repeats.' } },
  { key: 'hba1c', cat: 'diabetes', name: 'HbA1c (3-month average)', std: '%',
    units: { '%': 1, 'mmol/mol': v => v * 0.09148 + 2.152 },
    aliases: ['glycated haemoglobin', 'glycosylated hemoglobin', 'a1c', 'hb a1c', 'glycated hemoglobin'],
    normal: [null, 5.6], bHi: 6.4, critHi: 10, better: 'lower', method: false, plaus: [3, 20], dec: 1,
    guide: { high: 'HbA1c is in the diabetes range (6.5% or above). See a doctor for a treatment plan; aim for the target your doctor sets (often below 7%).',
      borderline: 'HbA1c is in the prediabetes range (5.7–6.4%). Lifestyle changes now can prevent or delay diabetes.' } },
  { key: 'eag', cat: 'diabetes', name: 'Estimated Average Glucose', std: 'mg/dL', units: MGDL_GLU,
    aliases: ['eag', 'mean blood glucose', 'average glucose'],
    normal: [null, 116], bHi: 139, better: 'lower', plaus: [50, 600], guide: {} },
  { key: 'insulin_fasting', cat: 'diabetes', name: 'Fasting Insulin', std: 'µIU/mL', units: { 'uiu/ml': 1, 'miu/l': 1, 'pmol/l': 1 / 6 },
    aliases: ['insulin fasting', 'serum insulin'], normal: [2, 25], better: 'range', method: true, plaus: [0.1, 500],
    guide: { high: 'Fasting insulin is high, which can point to insulin resistance. Discuss with a doctor.' } },

  // ---------- Lipids ----------
  { key: 'chol_total', cat: 'lipids', name: 'Total Cholesterol', std: 'mg/dL', units: CHOL,
    aliases: ['cholesterol', 'serum cholesterol', 'cholesterol total', 's. cholesterol'],
    normal: [null, 199], bHi: 239, better: 'lower', plaus: [50, 700],
    guide: { high: 'Total cholesterol is high (240 or above). Discuss heart-risk assessment with a doctor.',
      borderline: 'Total cholesterol is borderline (200–239). Cut fried and processed food, add fibre and stay active.' } },
  { key: 'ldl', cat: 'lipids', name: 'LDL Cholesterol ("bad")', std: 'mg/dL', units: CHOL,
    aliases: ['ldl cholesterol', 'ldl-c', 'ldl direct', 'low density lipoprotein'],
    normal: [null, 129], bHi: 159, critHi: 190, better: 'lower', plaus: [10, 500],
    guide: { high: 'LDL is high (160 or above). A doctor may recommend medicine depending on your overall heart risk.',
      borderline: 'LDL is borderline high (130–159). Below 100 is ideal. Less saturated fat, more fibre and exercise help.' } },
  { key: 'hdl', cat: 'lipids', name: 'HDL Cholesterol ("good")', std: 'mg/dL', units: CHOL,
    aliases: ['hdl cholesterol', 'hdl-c', 'high density lipoprotein'],
    normal: { m: [40, null], f: [50, null] }, better: 'higher', plaus: [5, 150],
    guide: { low: 'HDL ("good" cholesterol) is low. Regular aerobic exercise, not smoking and healthy fats (nuts, fish) can raise it.' } },
  { key: 'triglycerides', cat: 'lipids', name: 'Triglycerides', std: 'mg/dL', units: { 'mg/dl': 1, 'mmol/l': 88.57 },
    aliases: ['tg', 'serum triglycerides', 'triglyceride'],
    normal: [null, 149], bHi: 199, critHi: 500, better: 'lower', plaus: [10, 5000],
    guide: { high: 'Triglycerides are high. Cut sugar, refined carbs and alcohol; see a doctor, especially if above 500.',
      borderline: 'Triglycerides are borderline (150–199). Less sugar, sweets and alcohol usually bring them down.' } },
  { key: 'vldl', cat: 'lipids', name: 'VLDL Cholesterol', std: 'mg/dL', units: CHOL,
    aliases: ['vldl cholesterol', 'very low density lipoprotein'], normal: [null, 30], bHi: 40, better: 'lower', plaus: [1, 500],
    guide: { high: 'VLDL is high, usually alongside high triglycerides.' } },
  { key: 'non_hdl', cat: 'lipids', name: 'Non-HDL Cholesterol', std: 'mg/dL', units: CHOL,
    aliases: ['non hdl cholesterol', 'non-hdl'], normal: [null, 129], bHi: 159, better: 'lower', plaus: [20, 600],
    guide: { high: 'Non-HDL cholesterol is high, which adds to heart risk.', borderline: 'Non-HDL cholesterol is borderline.' } },
  { key: 'chol_hdl_ratio', cat: 'lipids', name: 'Total Cholesterol / HDL Ratio', std: 'ratio', units: { 'ratio': 1, '': 1 },
    aliases: ['chol/hdl ratio', 'tc/hdl', 'cholesterol hdl ratio'], normal: [null, 5], better: 'lower', plaus: [1, 20], dec: 1,
    guide: { high: 'Cholesterol/HDL ratio is above 5, which adds to heart risk. Below 3.5 is ideal.' } },
  { key: 'ldl_hdl_ratio', cat: 'lipids', name: 'LDL / HDL Ratio', std: 'ratio', units: { 'ratio': 1, '': 1 },
    aliases: ['ldl/hdl ratio'], normal: [null, 3.5], better: 'lower', plaus: [0.3, 15], dec: 1,
    guide: { high: 'LDL/HDL ratio is high, which adds to heart risk.' } },

  // ---------- Liver ----------
  { key: 'alt', cat: 'liver', name: 'SGPT / ALT', std: 'U/L', units: ENZ,
    aliases: ['sgpt', 'alanine aminotransferase', 'alt (sgpt)', 'sgpt (alt)'],
    normal: [null, 40], bHi: 80, critHi: 400, better: 'lower', method: true, plaus: [1, 10000],
    guide: { high: 'SGPT is well above normal, which suggests liver stress. See a doctor; fatty liver, alcohol, medicines and infections are common causes.',
      borderline: 'SGPT is mildly raised. Common causes are fatty liver, alcohol and some medicines. Weight loss and avoiding alcohol help.' } },
  { key: 'ast', cat: 'liver', name: 'SGOT / AST', std: 'U/L', units: ENZ,
    aliases: ['sgot', 'aspartate aminotransferase', 'ast (sgot)', 'sgot (ast)'],
    normal: [null, 40], bHi: 80, critHi: 400, better: 'lower', method: true, plaus: [1, 10000],
    guide: { high: 'SGOT is well above normal. See a doctor to find the cause.',
      borderline: 'SGOT is mildly raised. It can also rise after heavy exercise; recheck and review with a doctor.' } },
  { key: 'alp', cat: 'liver', name: 'Alkaline Phosphatase (ALP)', std: 'U/L', units: ENZ,
    aliases: ['alkaline phosphatase', 'alp', 'sap'], normal: [44, 147], better: 'range', method: true, plaus: [5, 3000],
    guide: { high: 'ALP is raised. It can come from the liver or bones; a doctor can tell which with further tests.',
      low: 'ALP is low; usually not serious, but mention it to your doctor.' } },
  { key: 'ggt', cat: 'liver', name: 'Gamma GT (GGT)', std: 'U/L', units: ENZ,
    aliases: ['ggt', 'gamma glutamyl transferase', 'ggtp', 'gamma gt'], normal: { m: [null, 55], f: [null, 38] }, bHi: 110,
    better: 'lower', method: true, plaus: [1, 3000],
    guide: { high: 'GGT is high; alcohol, fatty liver and some medicines are common causes.', borderline: 'GGT is mildly raised. Cutting alcohol often brings it down.' } },
  { key: 'bili_total', cat: 'liver', name: 'Total Bilirubin', std: 'mg/dL', units: { 'mg/dl': 1, 'umol/l': 1 / 17.1 },
    aliases: ['bilirubin total', 'serum bilirubin', 't. bilirubin'], normal: [null, 1.2], bHi: 2.0, critHi: 5, better: 'lower', plaus: [0.05, 40], dec: 2,
    guide: { high: 'Bilirubin is high. If you notice yellow eyes or dark urine, see a doctor promptly.',
      borderline: 'Bilirubin is slightly raised. This is often harmless (Gilbert\'s syndrome) but should be reviewed by a doctor.' } },
  { key: 'bili_direct', cat: 'liver', name: 'Direct Bilirubin', std: 'mg/dL', units: { 'mg/dl': 1, 'umol/l': 1 / 17.1 },
    aliases: ['bilirubin direct', 'conjugated bilirubin', 'd. bilirubin'], normal: [null, 0.3], bHi: 0.5, better: 'lower', plaus: [0, 30], dec: 2,
    guide: { high: 'Direct bilirubin is raised, which can point to a liver or bile-duct issue. See a doctor.' } },
  { key: 'bili_indirect', cat: 'liver', name: 'Indirect Bilirubin', std: 'mg/dL', units: { 'mg/dl': 1, 'umol/l': 1 / 17.1 },
    aliases: ['bilirubin indirect', 'unconjugated bilirubin'], normal: [null, 0.9], bHi: 1.5, better: 'lower', plaus: [0, 30], dec: 2, guide: {} },
  { key: 'albumin', cat: 'liver', name: 'Albumin', std: 'g/dL', units: GDL,
    aliases: ['serum albumin'], normal: [3.5, 5.2], bLo: 3.0, better: 'range', plaus: [1, 7], dec: 1,
    guide: { low: 'Albumin is low; it can relate to nutrition, liver or kidney health. Discuss with a doctor.' } },
  { key: 'protein_total', cat: 'liver', name: 'Total Protein', std: 'g/dL', units: GDL,
    aliases: ['serum protein', 'protein total'], normal: [6.0, 8.3], better: 'range', plaus: [2, 14], dec: 1, guide: {} },
  { key: 'globulin', cat: 'liver', name: 'Globulin', std: 'g/dL', units: GDL,
    aliases: ['serum globulin'], normal: [2.0, 3.5], better: 'range', plaus: [0.5, 10], dec: 1, guide: {} },

  // ---------- Kidney & electrolytes ----------
  { key: 'creatinine', cat: 'kidney', name: 'Creatinine', std: 'mg/dL', units: { 'mg/dl': 1, 'umol/l': 1 / 88.42 },
    aliases: ['serum creatinine', 's. creatinine', 'creatinine serum'], normal: { m: [0.7, 1.3], f: [0.6, 1.1] }, bHi: 1.5, critHi: 4,
    better: 'range', method: true, plaus: [0.1, 25], dec: 2,
    guide: { high: 'Creatinine is high, which can mean reduced kidney function. See a doctor; check blood pressure and sugar too.',
      borderline: 'Creatinine is slightly raised. Dehydration, high protein intake or some pain-killers can cause this. Recheck with a doctor.' } },
  { key: 'egfr', cat: 'kidney', name: 'eGFR (kidney filtration)', std: 'mL/min/1.73m²', units: { 'ml/min/1.73m2': 1, 'ml/min': 1 },
    aliases: ['egfr', 'estimated gfr', 'gfr'], normal: [90, null], bLo: 60, critLo: 15, better: 'higher', plaus: [1, 200], dec: 0,
    guide: { low: 'eGFR below 60 suggests reduced kidney function. See a doctor or nephrologist.',
      borderline: 'eGFR is mildly reduced (60–89). Common with age; keep blood pressure and sugar controlled and recheck.' } },
  { key: 'urea', cat: 'kidney', name: 'Blood Urea', std: 'mg/dL', units: { 'mg/dl': 1, 'mmol/l': 6.006 },
    aliases: ['urea', 'serum urea', 'blood urea'], normal: [15, 45], bHi: 60, better: 'range', plaus: [2, 500],
    guide: { high: 'Urea is raised. Dehydration, high protein or kidney issues can cause it.' } },
  { key: 'bun', cat: 'kidney', name: 'Blood Urea Nitrogen (BUN)', std: 'mg/dL', units: { 'mg/dl': 1, 'mmol/l': 2.801 },
    aliases: ['bun', 'urea nitrogen'], normal: [7, 20], bHi: 25, better: 'range', plaus: [1, 250],
    guide: { high: 'BUN is raised. Drink enough water and review with a doctor.' } },
  { key: 'uric_acid', cat: 'kidney', name: 'Uric Acid', std: 'mg/dL', units: { 'mg/dl': 1, 'umol/l': 1 / 59.48 },
    aliases: ['serum uric acid', 's. uric acid', 'urate'], normal: { m: [3.4, 7.0], f: [2.4, 6.0] }, bHi: 8.0, better: 'range', plaus: [0.5, 25], dec: 1,
    guide: { high: 'Uric acid is high, which raises the risk of gout and kidney stones. Drink more water and limit alcohol, red meat and sugary drinks.',
      borderline: 'Uric acid is slightly raised. Drink more water and cut sugary drinks and alcohol.' } },
  { key: 'sodium', cat: 'kidney', name: 'Sodium', std: 'mmol/L', units: { 'mmol/l': 1 },
    aliases: ['na', 'serum sodium', 'na+'], normal: [135, 145], critLo: 125, critHi: 155, better: 'range', plaus: [100, 190],
    guide: { low: 'Sodium is low. This can be caused by some medicines (e.g. diuretics) or drinking excess water. Speak to a doctor.',
      high: 'Sodium is high, often from dehydration. Speak to a doctor.' } },
  { key: 'potassium', cat: 'kidney', name: 'Potassium', std: 'mmol/L', units: { 'mmol/l': 1 },
    aliases: ['k', 'serum potassium', 'k+'], normal: [3.5, 5.1], critLo: 3.0, critHi: 6.0, better: 'range', plaus: [1, 10], dec: 1,
    guide: { low: 'Potassium is low. Speak to a doctor, especially if you take water tablets.',
      high: 'Potassium is high, which can affect the heart. Speak to a doctor promptly.' } },
  { key: 'chloride', cat: 'kidney', name: 'Chloride', std: 'mmol/L', units: { 'mmol/l': 1 },
    aliases: ['cl', 'serum chloride', 'cl-'], normal: [98, 107], better: 'range', plaus: [60, 150], guide: {} },
  { key: 'urine_acr', cat: 'kidney', name: 'Urine Albumin/Creatinine Ratio', std: 'mg/g', units: { 'mg/g': 1, 'ug/mg': 1, 'mg/mmol': 8.84 },
    aliases: ['acr', 'uacr', 'microalbumin creatinine ratio', 'urine microalbumin ratio'], normal: [null, 29], bHi: 300, better: 'lower', plaus: [0, 10000],
    guide: { high: 'Protein leak in urine is significant. See a doctor or nephrologist.',
      borderline: 'Urine albumin is raised (30–300), an early sign of kidney strain, common with diabetes or high blood pressure.' } },

  // ---------- Thyroid ----------
  { key: 'tsh', cat: 'thyroid', name: 'TSH', std: 'mIU/L', units: { 'miu/l': 1, 'uiu/ml': 1, 'miu/ml': 1 }, // many labs print mIU/mL when they mean µIU/mL
    aliases: ['thyroid stimulating hormone', 'tsh ultrasensitive', 'us-tsh', 'tsh 3rd generation'],
    normal: [0.4, 4.0], bLo: 0.1, bHi: 10, better: 'range', method: true, plaus: [0.001, 500], dec: 2,
    guide: { high: 'TSH is high (above 10), which suggests an underactive thyroid. See a doctor or endocrinologist.',
      borderline: 'TSH is slightly outside the normal range. Often rechecked with Free T4 in 6–12 weeks before any treatment.',
      low: 'TSH is very low, which can mean an overactive thyroid. See a doctor.' } },
  { key: 'ft4', cat: 'thyroid', name: 'Free T4', std: 'ng/dL', units: { 'ng/dl': 1, 'pmol/l': 1 / 12.87 },
    aliases: ['free t4', 'ft4', 'free thyroxine'], normal: [0.8, 1.8], better: 'range', method: true, plaus: [0.05, 10], dec: 2,
    guide: { high: 'Free T4 is high. See a doctor.', low: 'Free T4 is low. See a doctor.' } },
  { key: 'ft3', cat: 'thyroid', name: 'Free T3', std: 'pg/mL', units: { 'pg/ml': 1, 'pmol/l': 1 / 1.536 },
    aliases: ['free t3', 'ft3', 'free triiodothyronine'], normal: [2.3, 4.2], better: 'range', method: true, plaus: [0.3, 30], dec: 2,
    guide: { high: 'Free T3 is high. See a doctor.', low: 'Free T3 is low. See a doctor.' } },
  { key: 't4', cat: 'thyroid', name: 'Total T4', std: 'µg/dL', units: { 'ug/dl': 1, 'nmol/l': 1 / 12.87 },
    aliases: ['t4', 'total t4', 'thyroxine', 't4 total'], normal: [5.0, 12.0], better: 'range', method: true, plaus: [0.5, 40], dec: 1,
    guide: { high: 'Total T4 is high. See a doctor.', low: 'Total T4 is low. See a doctor.' } },
  { key: 't3', cat: 'thyroid', name: 'Total T3', std: 'ng/dL', units: { 'ng/dl': 1, 'nmol/l': 65.1, 'ng/ml': 100 },
    aliases: ['t3', 'total t3', 'triiodothyronine', 't3 total'], normal: [80, 200], better: 'range', method: true, plaus: [10, 1000],
    guide: { high: 'Total T3 is high. See a doctor.', low: 'Total T3 is low. See a doctor.' } },
  { key: 'anti_tpo', cat: 'thyroid', name: 'Anti-TPO Antibodies', std: 'IU/mL', units: { 'iu/ml': 1, 'u/ml': 1 },
    aliases: ['anti tpo', 'tpo antibodies', 'thyroid peroxidase antibodies'], normal: [null, 34], better: 'lower', method: true, plaus: [0, 10000],
    guide: { high: 'Thyroid antibodies are raised, suggesting autoimmune thyroid disease (e.g. Hashimoto\'s). Periodic TSH checks are advised.' } },

  // ---------- CBC ----------
  { key: 'hemoglobin', cat: 'cbc', name: 'Haemoglobin', std: 'g/dL', units: { 'g/dl': 1, 'g/l': 0.1, 'mmol/l': 1.611 },
    aliases: ['hb', 'hgb', 'hemoglobin', 'haemoglobin'], normal: { m: [13.0, 17.0], f: [12.0, 15.5] }, bLo: 11.0, critLo: 7,
    better: 'range', plaus: [2, 25], dec: 1,
    guide: { low: 'Haemoglobin is low (anaemia). Iron-rich foods help, but a doctor should find the cause (iron, B12, folate or other).',
      borderline: 'Haemoglobin is slightly low (mild anaemia). Iron-rich foods (greens, pulses, meat, dates) and vitamin C help absorption.',
      high: 'Haemoglobin is high. Dehydration or smoking can cause this; review with a doctor.' } },
  { key: 'wbc', cat: 'cbc', name: 'White Blood Cells (WBC)', std: '×10³/µL', units: COUNT_K,
    aliases: ['total leucocyte count', 'tlc', 'total wbc count', 'white blood cell count', 'leukocytes', 'total count'],
    normal: [4.0, 11.0], critLo: 2.0, critHi: 30, better: 'range', plaus: [0.1, 300], dec: 1,
    guide: { high: 'WBC is high, often due to infection or inflammation. Review with a doctor if it persists.',
      low: 'WBC is low. Some infections and medicines can cause this. Review with a doctor.' } },
  { key: 'platelets', cat: 'cbc', name: 'Platelets', std: '×10³/µL', units: { ...COUNT_K, 'lakh/ul': 100 },
    aliases: ['platelet count', 'plt', 'thrombocytes'], normal: [150, 410], bLo: 100, critLo: 50, critHi: 1000,
    better: 'range', plaus: [1, 3000], dec: 0,
    guide: { low: 'Platelets are low. Dengue and other infections are common causes in India. See a doctor, especially with fever or bleeding.',
      borderline: 'Platelets are slightly low. Recheck and review with a doctor.',
      high: 'Platelets are high. Review with a doctor.' } },
  { key: 'rbc', cat: 'cbc', name: 'Red Blood Cells (RBC)', std: '×10⁶/µL', units: { 'm/ul': 1 },
    aliases: ['rbc count', 'red cell count', 'erythrocytes', 'total rbc count'], normal: { m: [4.5, 5.5], f: [3.8, 4.8] },
    better: 'range', plaus: [1, 9], dec: 2, guide: {} },
  { key: 'hematocrit', cat: 'cbc', name: 'Haematocrit (PCV)', std: '%', units: { '%': 1 },
    aliases: ['pcv', 'hct', 'packed cell volume', 'hematocrit'], normal: { m: [40, 50], f: [36, 46] }, better: 'range', plaus: [10, 75], dec: 1, guide: {} },
  { key: 'mcv', cat: 'cbc', name: 'MCV', std: 'fL', units: { 'fl': 1 }, aliases: ['mean corpuscular volume'], normal: [83, 101], better: 'range', plaus: [40, 150], dec: 1,
    guide: { low: 'Small red cells (low MCV) often point to iron deficiency.', high: 'Large red cells (high MCV) can point to B12 or folate deficiency.' } },
  { key: 'mch', cat: 'cbc', name: 'MCH', std: 'pg', units: { 'pg': 1 }, aliases: ['mean corpuscular hemoglobin'], normal: [27, 32], better: 'range', plaus: [10, 50], dec: 1, guide: {} },
  { key: 'mchc', cat: 'cbc', name: 'MCHC', std: 'g/dL', units: GDL, aliases: ['mean corpuscular hemoglobin concentration'], normal: [31.5, 34.5], better: 'range', plaus: [20, 45], dec: 1, guide: {} },
  { key: 'rdw', cat: 'cbc', name: 'RDW', std: '%', units: { '%': 1 }, aliases: ['rdw-cv', 'red cell distribution width'], normal: [11.6, 14.0], better: 'range', plaus: [5, 40], dec: 1, guide: {} },
  { key: 'neutrophils', cat: 'cbc', name: 'Neutrophils', std: '%', units: { '%': 1 }, aliases: ['polymorphs', 'neutrophil'], normal: [40, 80], better: 'range', plaus: [0, 100], dec: 0, guide: {} },
  { key: 'lymphocytes', cat: 'cbc', name: 'Lymphocytes', std: '%', units: { '%': 1 }, aliases: ['lymphocyte'], normal: [20, 40], better: 'range', plaus: [0, 100], dec: 0, guide: {} },
  { key: 'eosinophils', cat: 'cbc', name: 'Eosinophils', std: '%', units: { '%': 1 }, aliases: ['eosinophil'], normal: [1, 6], better: 'range', plaus: [0, 100], dec: 0,
    guide: { high: 'Eosinophils are raised, commonly from allergies or worm infestation.' } },
  { key: 'monocytes', cat: 'cbc', name: 'Monocytes', std: '%', units: { '%': 1 }, aliases: ['monocyte'], normal: [2, 10], better: 'range', plaus: [0, 100], dec: 0, guide: {} },
  { key: 'basophils', cat: 'cbc', name: 'Basophils', std: '%', units: { '%': 1 }, aliases: ['basophil'], normal: [0, 2], better: 'range', plaus: [0, 100], dec: 0, guide: {} },
  { key: 'esr', cat: 'cbc', name: 'ESR', std: 'mm/hr', units: { 'mm/hr': 1 }, aliases: ['erythrocyte sedimentation rate'],
    normal: { m: [0, 15], f: [0, 20] }, bHi: 30, better: 'lower', method: true, plaus: [0, 150], dec: 0,
    guide: { high: 'ESR is raised, a general sign of inflammation or infection. Review with a doctor.' } },

  // ---------- Vitamins & minerals ----------
  { key: 'vit_d', cat: 'vitamins', name: 'Vitamin D (25-OH)', std: 'ng/mL', units: { 'ng/ml': 1, 'nmol/l': 1 / 2.496 },
    aliases: ['25-oh vitamin d', '25 hydroxy vitamin d', 'vitamin d3', 'vitamin d total', 'vit d'],
    normal: [30, 100], bLo: 20, critHi: 150, better: 'range', method: true, plaus: [1, 300], dec: 1,
    guide: { low: 'Vitamin D is deficient (below 20). Very common in India. A doctor will usually prescribe a supplement course; morning sunlight helps.',
      borderline: 'Vitamin D is insufficient (20–29). Sunlight and a supplement as advised by a doctor can help.',
      high: 'Vitamin D is very high, usually from over-supplementation. Stop supplements and check with a doctor.' } },
  { key: 'vit_b12', cat: 'vitamins', name: 'Vitamin B12', std: 'pg/mL', units: { 'pg/ml': 1, 'ng/l': 1, 'pmol/l': 1.355 },
    aliases: ['b12', 'cobalamin', 'cyanocobalamin', 'vitamin b-12'], normal: [300, 900], bLo: 200, bHi: 2000, better: 'range', method: true, plaus: [20, 5000], dec: 0,
    guide: { low: 'Vitamin B12 is low. Common in vegetarians. A doctor may advise supplements or injections.',
      borderline: 'Vitamin B12 is on the lower side. Dairy, eggs or a supplement can help, especially for vegetarians.',
      high: 'Vitamin B12 is high; usually due to supplements. Mention it to your doctor.' } },
  { key: 'folate', cat: 'vitamins', name: 'Folate (Folic Acid)', std: 'ng/mL', units: { 'ng/ml': 1, 'nmol/l': 1 / 2.266 },
    aliases: ['folic acid', 'serum folate'], normal: [4, null], bLo: 3, better: 'higher', method: true, plaus: [0.1, 100], dec: 1,
    guide: { low: 'Folate is low. Green leafy vegetables, pulses and a supplement (if prescribed) help.' } },
  { key: 'iron', cat: 'vitamins', name: 'Serum Iron', std: 'µg/dL', units: { 'ug/dl': 1, 'umol/l': 5.585 },
    aliases: ['iron', 's. iron'], normal: { m: [65, 175], f: [50, 170] }, better: 'range', plaus: [5, 600],
    guide: { low: 'Iron is low. Iron-rich foods help; a doctor may prescribe iron tablets.' } },
  { key: 'ferritin', cat: 'vitamins', name: 'Ferritin (iron stores)', std: 'ng/mL', units: { 'ng/ml': 1, 'ug/l': 1 },
    aliases: ['serum ferritin'], normal: { m: [30, 400], f: [15, 150] }, better: 'range', method: true, plaus: [1, 10000],
    guide: { low: 'Ferritin (iron stores) is low, an early sign of iron deficiency.', high: 'Ferritin is high; inflammation or iron overload can cause this. Review with a doctor.' } },
  { key: 'tibc', cat: 'vitamins', name: 'TIBC', std: 'µg/dL', units: { 'ug/dl': 1, 'umol/l': 5.585 },
    aliases: ['total iron binding capacity'], normal: [250, 450], better: 'range', plaus: [50, 1000], guide: {} },
  { key: 'calcium', cat: 'vitamins', name: 'Calcium', std: 'mg/dL', units: { 'mg/dl': 1, 'mmol/l': 4.008 },
    aliases: ['serum calcium', 'total calcium', 'ca'], normal: [8.5, 10.5], critLo: 7, critHi: 12, better: 'range', plaus: [3, 20], dec: 1,
    guide: { low: 'Calcium is low; often linked with low Vitamin D. Review with a doctor.', high: 'Calcium is high. See a doctor.' } },
  { key: 'magnesium', cat: 'vitamins', name: 'Magnesium', std: 'mg/dL', units: { 'mg/dl': 1, 'mmol/l': 2.431 },
    aliases: ['serum magnesium', 'mg'], normal: [1.7, 2.2], better: 'range', plaus: [0.3, 6], dec: 1, guide: {} },
  { key: 'phosphorus', cat: 'vitamins', name: 'Phosphorus', std: 'mg/dL', units: { 'mg/dl': 1, 'mmol/l': 3.097 },
    aliases: ['phosphate', 'inorganic phosphorus', 'serum phosphorus'], normal: [2.5, 4.5], better: 'range', plaus: [0.5, 15], dec: 1, guide: {} },

  // ---------- Other common tests ----------
  { key: 'crp', cat: 'other', name: 'CRP (C-Reactive Protein)', std: 'mg/L', units: { 'mg/l': 1, 'mg/dl': 10 },
    aliases: ['c reactive protein', 'crp quantitative'], normal: [null, 5], bHi: 10, better: 'lower', method: true, plaus: [0, 500], dec: 1,
    guide: { high: 'CRP is raised, a sign of inflammation or infection. Review with a doctor.' } },
  { key: 'hs_crp', cat: 'other', name: 'hs-CRP (heart risk)', std: 'mg/L', units: { 'mg/l': 1, 'mg/dl': 10 },
    aliases: ['high sensitivity crp', 'hscrp', 'hs crp'], normal: [null, 1], bHi: 3, better: 'lower', method: true, plaus: [0, 300], dec: 1,
    guide: { high: 'hs-CRP above 3 suggests higher heart risk (if no current infection).', borderline: 'hs-CRP is in the average-risk range (1–3).' } },
  { key: 'psa', cat: 'other', name: 'PSA (Prostate)', std: 'ng/mL', units: { 'ng/ml': 1, 'ug/l': 1 },
    aliases: ['prostate specific antigen', 'total psa'], normal: [null, 4], bHi: 10, better: 'lower', method: true, plaus: [0, 5000], dec: 2,
    guide: { high: 'PSA is raised. See a urologist.', borderline: 'PSA is mildly raised. Discuss with a doctor or urologist.' } },
];

export const TEST_BY_KEY = Object.fromEntries(TESTS.map(t => [t.key, t]));
export const CAT_BY_KEY = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));

// List sent to the AI so it can map report lines to catalogue keys.
export function testListForAI() {
  return TESTS.map(t => ({ key: t.key, name: t.name, aliases: t.aliases.slice(0, 4).join(', ') }));
}

// Match a free-text test name to a catalogue key (used for manual entry and as AI fallback).
export function matchTest(name) {
  if (!name) return null;
  const n = name.toLowerCase().replace(/[^a-z0-9%+/ -]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const t of TESTS) {
    if (t.name.toLowerCase() === n || t.key === n) return t.key;
    if (t.aliases.some(a => a === n)) return t.key;
  }
  return null;
}
