// Fictional prototype data. No real facility services, addresses, available slots or eligibility are asserted.
const photos = {
  exterior: {src:'/gallery-exterior.jpg',alt:'Illustrative exterior of a contemporary medical facility'},
  reception: {src:'/gallery-reception.jpg',alt:'Illustrative clinic reception with light blue waiting-area chairs'},
  exam: {src:'/gallery-exam.jpg',alt:'Illustrative consultation room with an examination couch'},
  corridor: {src:'/gallery-corridor.jpg',alt:'Illustrative hospital corridor with blue doors and warm wood panels'},
};
const gallery = (...p) => p.map(key => photos[key]);
export const facilityDetails = {
  UC01: {
    description:'A fictional outpatient cardiology clinic with space for scheduled consultations, heart-health follow-ups and routine heart testing.',
    district:'Maadi, Cairo',
    hours:'Sun–Thu, 09:00–18:00',
    services:['Cardiology consultations','Resting electrocardiograms (ECGs)','Blood pressure follow-ups'],
    gallery:gallery('reception','exam','corridor'),
  },
  UC02: {
    description:'A fictional general hospital with a family medicine department for routine health reviews and follow-up visits.',
    district:'New Cairo, Cairo',
    hours:'Sat–Thu, 09:00–20:00',
    services:['Family medicine consultations','Preventive check-ups','Care coordination and referrals'],
    gallery:gallery('exterior','reception','corridor','exam'),
  },
  UC03: {
    description:'A fictional outpatient dermatology practice for scheduled skin, hair and nail consultations.',
    district:'Dokki, Giza',
    hours:'Sat–Thu, 09:00–17:00',
    services:['General dermatology','Acne and eczema follow-ups','Hair and nail assessments'],
    gallery:gallery('exam','reception'),
  },
  UC04: {
    description:'A fictional hospital with a scheduled orthopedics clinic for joint, bone and sports injury assessments.',
    district:'Smouha, Alexandria',
    hours:'Sat–Thu, 09:00–19:00',
    services:['Orthopedic consultations','Sports injury assessments','Rehabilitation referrals'],
    gallery:gallery('exterior','corridor','exam'),
  },
  UC05: {
    description:'A fictional child-friendly clinic for routine pediatric appointments and developmental check-ins.',
    district:'East Bank, Luxor',
    hours:'Sat–Wed, 09:00–16:00',
    services:['Pediatric consultations','Developmental check-ins','Routine child health reviews'],
    gallery:gallery('reception','exam'),
  },
  UC06: {
    description:'A fictional appointment-based diagnostics center. The referring clinician should confirm any preparation before a test.',
    district:'Aswan City, Aswan',
    hours:'Sat–Thu, 09:00–16:00',
    services:['Sample collection','Routine laboratory panels','Results coordination'],
    gallery:gallery('corridor','reception','exam'),
  },
  UC07: {
    description:'A fictional hospital with an outpatient cardiology service for clinical assessments and scheduled follow-up visits.',
    district:'Mansoura, Dakahlia',
    hours:'Sun–Thu, 09:00–19:00',
    services:['Cardiology consultations','Resting electrocardiograms (ECGs)','Cardiology follow-ups'],
    gallery:gallery('exterior','corridor','exam'),
  },
  UC08: {
    description:'A fictional neighborhood clinic for family medicine, recurring care and coordination with specialists.',
    district:'Al Arab, Port Said',
    hours:'Sat–Thu, 09:00–18:00',
    services:['Family medicine consultations','Routine check-ups','Chronic-care reviews'],
    gallery:gallery('reception','exam','corridor'),
  },
  UC09: {
    description:'A fictional outpatient clinic specializing in scheduled appointments for orthopedic and mobility concerns.',
    district:'Hurghada, Red Sea',
    hours:'Sun–Thu, 09:00–17:00',
    services:['Orthopedic consultations','Mobility assessments','Post-injury follow-ups'],
    gallery:gallery('exam','reception','corridor'),
  },
  UC10: {
    description:'A fictional hospital with outpatient pediatric services. This example has no participating demo insurance plan.',
    district:'Asyut City, Asyut',
    hours:'Sat–Thu, 09:00–18:00',
    services:['Pediatric consultations','Growth and development reviews','Pediatric follow-ups'],
    gallery:gallery('exterior','reception','exam','corridor'),
  },
};
