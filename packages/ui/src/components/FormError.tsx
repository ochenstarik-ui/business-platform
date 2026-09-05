import React, { forwardRef } from 'react';
import { formatError } from '../form/formatError.js';
import { useFormContext } from '../form/FormContext.js';
import type { ValidationError } from '../form/types.js';
import { Alert, type AlertSeverity } from './Alert.js';

export interface FormErrorProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  code?: string | undefined;
  params?: Record<string, unknown> | undefined;
  title?: React.ReactNode | undefined;
  message?: React.ReactNode | undefined;
  severity?: AlertSeverity | undefined;
  dismissible?: boolean | undefined;
  onClose?: (() => void) | undefined;
}

export const FormError = forwardRef<HTMLDivElement, FormErrorProps>(function FormError(
  {
    code: explicitCode,
    params: explicitParams,
    title,
    message: explicitMessage,
    severity = 'danger',
    dismissible = false,
    onClose,
    children,
    className = '',
    ...rest
  },
  ref,
) {
  const form = useFormContext();

  const serverError = form?.serverError;

  let errorCode = explicitCode;
  let errorParams = explicitParams;

  if (!errorCode && !explicitMessage && !children && serverError) {
    if (typeof serverError === 'string') {
      errorCode = serverError;
    } else if (typeof serverError === 'object' && serverError !== null) {
      errorCode = (serverError as ValidationError).code;
      errorParams = (serverError as ValidationError).params;
    }
  }

  const errObj: ValidationError | undefined = errorCode
    ? errorParams !== undefined
      ? { code: errorCode, params: errorParams }
      : { code: errorCode }
    : undefined;

  const localizedErrorMessage = errObj ? formatError(errObj) : undefined;

  const content = children || explicitMessage || localizedErrorMessage;

  if (!content) {
    return null;
  }

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else if (form) {
      form.clearServerError();
    }
  };

  return (
    <Alert
      ref={ref}
      severity={severity}
      title={title}
      dismissible={dismissible || Boolean(form?.clearServerError)}
      onClose={handleClose}
      className={`krona-form-error ${className}`.trim()}
      {...rest}
    >
      {content}
    </Alert>
  );
});
