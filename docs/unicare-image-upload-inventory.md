# UniCare upload surface inventory

The server-only MIME policy recognizes bytes for PDF, PNG and JPEG with matching extensions. JPEG supports both JPG and JPEG spellings. PDF is valid only on the document surfaces. Unknown surfaces are rejected. The trusted server handler supplies the surface; users cannot select it from requests. These byte checks identify format, not whether contents are safe.

| Surface | Current form/storage | What this draft changes |
| --- | --- | --- |
| User, patient and doctor profile pictures | Fixed avatar selections displayed by the profile page. `/api/profile-detail` modifies enumerated profile data, not photo bytes. | Defines and unit tests the PNG/JPG/JPEG-only policy; no upload or replacement API exists here yet. |
| Hospital and clinic pictures | Public displays use selected gallery assets. The admin CMS facility editor retains existing photo data and updates text/metadata but does not take uploaded bytes. | Same image policy available to a future capability-scoped asset workflow. No new route or public media link. |
| Blog cover pictures | The editorial and CMS workflows use existing reviewed paths and vetted images; a CMS article edit preserves existing image information. | Same image policy; no editorial upload endpoint or approval flow is added. Existing site assets and publishing are unchanged. |
| Patient, doctor and other signed-in profile documents | Exact PDF fixture on the legacy path; draft #8 adds an opt-in MIME-only wizard on the private loopback Worker. | Routes the opt-in wizard's server-side validation through the appropriate document policy. Self-profile and granted attended patient visits keep their existing authorization and private attachment download rules. Production remains off. |

An actual image uploader needs an authenticated route, authorization for the target record (self for personal pictures and approved editors for public content), private draft storage and explicit publication for facilities/blog, tested spend limits and cleanup. A MIME decision alone never authorizes upload or publishing. Keep the live site and stored records unchanged while verifying each role and workflow against a synthetic test environment.
