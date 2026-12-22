# Voice-First Form Assistant
### Project Description & Development Guide

**Document type:** Project Specification / PRD  
**Project status:** Initial specification  
**Target platform:** Chrome browser extension with an application-style interface  
**Target users:** People with visual and motor disabilities

---

# 1. Project Overview

## 1.1 Description

Voice-First Form Assistant is an AI-powered accessibility application designed to help people with visual and motor disabilities complete online forms through natural conversation.

Traditional online forms often require users to navigate numerous fields, interact with dropdown menus, select options, enter information in specific formats, and understand potentially complicated instructions.

These interactions can create significant barriers for people who have difficulty seeing, navigating, or physically interacting with conventional interfaces.

The application addresses these barriers by introducing a conversational interface that allows users to interact with forms using their voice.

Rather than simply converting speech into text, the assistant understands the user's intentions, interprets their responses, adapts information to the expected format, and interacts with the underlying form.

The user remains in control throughout the process, with the ability to correct answers, navigate between fields, request explanations, and review their information before submission.

## 1.2 Vision

Make online forms more accessible by allowing people to complete them through natural, conversational interaction rather than relying exclusively on conventional visual and manual input.

## 1.3 Core Value Proposition

**Users should be able to communicate what they want to enter, rather than having to figure out how to interact with every individual form element.**

For example, a user should be able to say "Canada" instead of navigating a dropdown containing hundreds of countries, or verbally provide a date without worrying about the exact formatting expected by the website.

---

# 2. Target Audience

## 2.1 Primary Users

### Blind and Low-Vision Individuals

Potential difficulties:
- Identifying form fields and their labels.
- Understanding the structure of complex forms.
- Navigating dropdowns and other interactive elements.
- Identifying validation errors.
- Knowing which fields are required.

How the application helps:
- Reads questions and instructions aloud.
- Announces available options.
- Provides spoken feedback.
- Allows users to navigate forms through conversation.
- Announces errors and missing information.

### Individuals with Motor Disabilities

Potential difficulties:
- Typing information.
- Repeatedly clicking interactive elements.
- Navigating between fields.
- Interacting with complicated dropdowns.
- Performing repetitive form-entry tasks.

How the application helps:
- Accepts spoken answers.
- Automatically fills supported fields.
- Supports voice-based navigation.
- Allows users to correct information without manually locating fields.

## 2.2 Scope Boundaries

The initial product focuses on these two groups rather than attempting to address every accessibility challenge.

Other populations may benefit from the application, but they are not the primary design targets.

---

# 3. Product Experience

## 3.1 Interaction Model

The application uses a hybrid conversational model.

Guided interaction is the default, but users can interrupt the assistant and issue independent commands.

### Guided Mode

The assistant:
1. Identifies the form.
2. Identifies the next relevant field.
3. Reads its label and instructions aloud.
4. Listens to the user's response.
5. Interprets and validates the response.
6. Fills the appropriate field.
7. Confirms the result.
8. Proceeds to the next field.

### User-Directed Interaction

Users can interrupt the guided process with commands such as:

- "Go back."
- "Skip this question."
- "Change my previous answer."
- "Explain this question."
- "Repeat that."
- "What are my available options?"
- "Go to the next question."
- "Cancel."

The assistant should retain its current context when handling interruptions.

## 3.2 Example Interaction

**Assistant:** What country do you currently reside in?

**User:** Canada.

**Assistant:** I've selected Canada. Which province do you live in?

**User:** Quebec.

**Assistant:** I've selected Quebec.

**Assistant:** What is your date of birth?

**User:** December eighteenth, two thousand six.

**Assistant:** Your date of birth is December 18, 2006. Is that correct?

**User:** Yes.

**Assistant:** Perfect. Let's continue.

This interaction illustrates the intended experience: users communicate naturally without needing to understand the underlying structure of the form.

---

# 4. Functional Requirements

## 4.1 Form Detection and Interpretation

The application must be capable of identifying supported form elements on the active webpage.

It should extract relevant information, including:

- Field labels.
- Input types.
- Placeholders.
- Required attributes.
- Available options.
- Field descriptions.
- Validation constraints.

The application should use HTML and DOM information whenever available rather than relying exclusively on visual interpretation.

## 4.2 Supported Form Elements

### Core Support

| Element | Expected functionality |
|---|---|
| Text input | Accept and insert spoken answers |
| Email input | Interpret and validate email addresses |
| Telephone input | Interpret spoken phone numbers |
| Date input | Normalize natural-language dates |
| Dropdown | Match spoken answers to available options |
| Radio buttons | Select the intended option |
| Checkboxes | Select or deselect options |
| Text areas | Accept longer spoken responses |

### Optional Support

The architecture should ideally accommodate:

- File uploads.
- Multi-page forms.
- Dynamically generated fields.
- Custom dropdown components.
- More complex interactive form elements.

These features are not mandatory for the initial implementation.

## 4.3 Conversational Interaction

The application must support:

- Text-to-speech responses.
- Speech-to-text input.
- Guided question-and-answer interaction.
- User interruptions.
- Previous-field navigation.
- Answer corrections.
- Field skipping when permitted.
- Repeated questions.
- Spoken explanations.

## 4.4 AI Interpretation

The AI component should interpret natural-language responses and convert them into information suitable for the target form.

Examples:

| Spoken response | Expected interpretation |
|---|---|
| "Canada" | Match the corresponding country option |
| "December eighteenth, two thousand six" | Normalize into the required date format |
| "My email is dory at example dot com" | Interpret the email address |
| "I live in Montreal, Quebec, Canada" | Extract relevant location information |
| "Actually, I meant the nineteenth" | Interpret as a correction |
| "I don't understand this question" | Request an explanation of the current field |

The AI must not invent missing information or silently replace uncertain answers.

When confidence is insufficient, the assistant should request clarification.

## 4.5 Form Completion

The application must:

- Insert interpreted answers into the correct fields.
- Handle supported input types.
- Trigger appropriate input and change events.
- Maintain an internal representation of completed fields.
- Detect unsuccessful field updates.
- Provide feedback after completing an operation.

## 4.6 Validation and Review

Before submission, the application should:

1. Check required fields.
2. Identify invalid values.
3. Identify unanswered questions.
4. Read back relevant answers.
5. Allow corrections.
6. Request explicit confirmation before submission.

Submission must never occur simply because the assistant believes the form is complete.

## 4.7 Session Management

The application should support:

- Starting a form-completion session.
- Pausing interaction.
- Resuming the current session.
- Cancelling the session.
- Clearing session information.

---

# 5. Non-Functional Requirements

## 5.1 Accessibility

- The interface must be keyboard accessible.
- Important interactions must have appropriate screen-reader labels.
- The application must provide spoken feedback.
- Visual status indicators must not be the only source of information.
- Users should be able to control speech playback.
- The interface should avoid unnecessary visual complexity.

## 5.2 Reliability

- The assistant must not fill fields without identifying their intended purpose.
- Invalid or ambiguous responses must be handled safely.
- Failed field updates must be detected.
- The application must maintain consistent conversation state.
- Submission must require explicit confirmation.

## 5.3 Privacy and Security

- No passwords will be collected or processed.
- No database is required for the initial version.
- Completed form information should not be persistently stored.
- External AI requests should contain only the information necessary for the operation.
- Speech-processing services must be disclosed to users.
- Session information should be cleared when the user finishes or cancels.
- API credentials must not be exposed in client-side code.

## 5.4 Compatibility

The initial implementation targets Chromium-based browsers and standard HTML forms.

Compatibility with complex third-party form builders is a stretch goal.

---

# 6. Technical Architecture

## 6.1 Proposed Architecture

The application consists of five principal components.

### A. Browser Integration Layer

Responsibilities:
- Inspect the active webpage.
- Identify forms and supported elements.
- Extract field metadata.
- Fill form elements.
- Detect changes and validation errors.
- Handle browser permissions.

### B. User Interface Layer

Responsibilities:
- Display the assistant.
- Present conversation history.
- Display form progress.
- Provide microphone controls.
- Allow manual corrections.
- Display the current field and its status.

### C. Conversation Controller

Responsibilities:
- Manage the current interaction.
- Track the active field.
- Handle interruptions.
- Interpret user commands.
- Coordinate speech, AI and browser operations.
- Maintain conversation state.

### D. Speech Layer

Responsibilities:
- Convert spoken audio into text.
- Convert assistant responses into speech.
- Handle microphone permissions.
- Manage listening and playback states.

### E. AI Interpretation Layer

Responsibilities:
- Interpret natural-language responses.
- Normalize answers.
- Match responses to available form options.
- Understand corrections.
- Interpret user commands.
- Explain complicated questions.

## 6.2 Proposed Technology Stack

| Component | Proposed technology |
|---|---|
| Frontend | React |
| Language | TypeScript |
| UI styling | CSS / Tailwind CSS |
| Browser integration | Chrome Extension APIs |
| Speech-to-text | Browser API or external STT provider |
| Text-to-speech | Browser TTS or external provider |
| AI interpretation | LLM API |
| State management | React state + conversation state machine |
| Build tooling | Vite |

These choices are provisional and should be validated before implementation.

A backend may be introduced if necessary to securely proxy external API requests and protect API credentials. A persistent database is not currently required.

---

# 7. Conversation State Machine

The conversation controller should use an explicit state machine rather than relying on loosely connected event handlers.

## Proposed States

1. IDLE
2. DETECTING_FORM
3. ANALYZING_FORM
4. ANNOUNCING_FIELD
5. LISTENING
6. INTERPRETING_RESPONSE
7. VALIDATING_RESPONSE
8. FILLING_FIELD
9. CONFIRMING_FIELD
10. HANDLING_COMMAND
11. REVIEWING_FORM
12. AWAITING_SUBMISSION_CONFIRMATION
13. SUBMITTING
14. COMPLETED
15. CANCELLED
16. ERROR

The state machine must support transitions caused by:
- User responses.
- Interruptions.
- Validation failures.
- Browser events.
- Speech-recognition errors.
- User cancellation.

The system should prevent conflicting operations, such as continuing to listen while the assistant is speaking.

---

# 8. AI and Speech Processing Strategy

## 8.1 AI Responsibilities

AI should be used where natural-language understanding provides a meaningful advantage.

Primary responsibilities:

- Semantic interpretation.
- Answer normalization.
- Matching answers to available options.
- Understanding conversational corrections.
- Interpreting navigation commands.
- Simplifying complicated field instructions.

## 8.2 Deterministic Responsibilities

Not every operation requires AI.

The following should remain deterministic whenever possible:

- DOM inspection.
- Field identification.
- Input insertion.
- Required-field detection.
- Email and date validation.
- Option matching after interpretation.
- Conversation state transitions.
- Submission confirmation.

## 8.3 Speech Recognition

The selected STT solution should be evaluated for:

- Accuracy.
- Latency.
- Accent variation.
- Handling of numbers and dates.
- Handling of speech disfluencies.
- Privacy.
- Browser compatibility.

The system should distinguish between speech-recognition uncertainty and AI interpretation uncertainty.

An LLM must not be used to conceal poor transcription accuracy.

---

# 9. CAPTCHA and Special Cases

The application will not attempt to automatically solve or bypass CAPTCHA challenges.

Instead, it may:
- Detect the presence of CAPTCHA.
- Inform the user.
- Pause automated form completion.
- Direct the user to an available accessible verification method.
- Resume once verification is completed.

Authentication and password fields are excluded from the demonstration.

---

# 10. Development Priorities

## Tier 1: Core Implementation

These features constitute the minimum viable product.

- Browser extension foundation.
- Application-style assistant interface.
- Form detection.
- Field metadata extraction.
- Guided conversational interaction.
- Speech-to-text.
- Text-to-speech.
- AI interpretation.
- Answer normalization.
- Automatic field completion.
- Dropdown and checkbox handling.
- Previous-field navigation.
- Answer corrections.
- Basic validation.
- Form review.
- Explicit submission confirmation.
- Privacy safeguards.

## Tier 2: Stretch Features

Implement only after the core experience is reliable.

- Multi-page form support.
- Dynamic form detection.
- File uploads.
- Custom dropdowns.
- Advanced interruption handling.
- More sophisticated natural-language commands.
- Detailed explanations of complicated questions.
- CAPTCHA accessibility assistance.

## Tier 3: Future Development

- Broader browser compatibility.
- Additional speech customization.
- User-specific accessibility preferences.
- Improved support for diverse speech patterns.
- More sophisticated authentication workflows.
- Additional accessibility integrations.

---

# 11. Demonstration Strategy

The demonstration should use a controlled, realistic HTML form.

## Proposed Demonstration Form

| Field | Type |
|---|---|
| Full name | Text |
| Email address | Email |
| Phone number | Telephone |
| Date of birth | Date |
| Country | Dropdown |
| Province | Dropdown |
| Employment status | Radio buttons |
| Interests | Checkboxes |
| Additional information | Text area |

## Demonstration Sequence

| Step | It asks for | You say |
|---|---|---|
| 1 | Full name | "John Smith" |
| 2 | Email | "john at example dot com" |
| 3 | Phone | "skip" |
| 4 | Date of birth | "March fifteenth, two thousand" |
| 5 | Country | "actually I meant March sixteenth, two thousand" |
| 6 | Country (asked again) | "what are my options", then "Canada" |
| 7 | Province | "Quebec" |
| 8 | Employment | "go to phone" |
| 9 | Phone | "five one four, five five five, zero one zero zero" |
| 10 | Employment (asked again) | "I just finished school and I'm looking for work" |
| 11 | If it asks which you mean | "unemployed" |
| 12 | Interests | "music and travel" |
| 13 | Anything else | "I am excited to join" |
| 14 | Nickname | "Johnny" |
| 15 | Membership ID | "one two three four five" |
| 16 | How did you hear about us | "social media" |
| 17 | Submit confirmation | "yes" |

The demonstration should showcase both the accessibility benefits and the underlying engineering.

---

# 12. Responsible AI

The project must explicitly address responsible AI considerations.

## Privacy

Users may communicate sensitive personal information. The application should minimize data transmission, avoid persistent storage and disclose external processing.

## Accuracy

Speech recognition and language models can misunderstand users. The application must validate interpreted information and request clarification when uncertain.

## User Autonomy

The assistant must not make decisions or submit information without the user's explicit authorization.

## Accessibility and Inclusivity

Speech recognition may perform differently across accents, speech patterns and communication styles. Testing should identify limitations rather than assuming uniform accuracy.

## Transparency

Users should understand when AI is interpreting information, when speech is externally processed and when the assistant is uncertain.

## Security

The application should avoid collecting passwords, protect API credentials and prevent unintended form submissions.

---

# 13. Testing Strategy

Testing should cover both individual components and complete user interactions.

## Functional Testing

- Detect supported form elements.
- Extract labels and descriptions.
- Fill the correct fields.
- Handle dropdown options.
- Normalize dates and other structured information.
- Correct previous answers.
- Skip optional questions.
- Detect required fields.
- Prevent unauthorized submission.

## Conversational Testing

- Normal responses.
- Ambiguous responses.
- Interrupted responses.
- Corrections.
- Repeated questions.
- Invalid answers.
- Cancellation.
- Speech-recognition failures.

## Accessibility Testing

- Keyboard navigation.
- Screen-reader compatibility.
- Spoken feedback.
- Visual status indicators.
- Usability without relying on visual interaction.

## Reliability Testing

- Different HTML structures.
- Missing labels.
- Dynamically generated elements.
- Failed DOM updates.
- Invalid form values.
- Browser permission failures.

---

# 14. Success Criteria

The initial implementation will be considered successful when:

1. The assistant can identify and interpret a supported HTML form.
2. Users can complete its core fields through spoken interaction.
3. Natural-language answers can be normalized into appropriate field values.
4. Users can correct answers and navigate the form conversationally.
5. The application detects invalid or missing information.
6. The assistant can review completed information.
7. Submission requires explicit confirmation.
8. The demonstration works reliably from beginning to end.

The primary measure of success is not the number of supported features, but whether a user can independently complete a realistic form through conversation.

---

# 15. Development Philosophy

The project should prioritize:

- Reliable functionality over feature quantity.
- Meaningful AI integration over unnecessary AI usage.
- Accessibility over visual novelty.
- Modular architecture over tightly coupled implementation.
- User autonomy over excessive automation.
- A polished demonstration over unsupported compatibility claims.

The initial implementation should be narrow enough to complete within the hackathon timeline while remaining extensible for future development.

**The ultimate objective is to demonstrate that completing an online form can become a conversation rather than a sequence of manual interactions.**