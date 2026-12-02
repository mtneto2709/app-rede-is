import { Type } from "class-transformer";
import { ArrayMinSize, IsArray, IsOptional, IsString, ValidateNested } from "class-validator";

class AnswerDto {
  @IsString()
  questionId!: string;

  @IsString()
  optionId!: string;
}

export class SubmitQuestionnaireDto {
  @IsString()
  attemptId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AnswerDto)
  answers!: AnswerDto[];

  /** Versão dos Termos de Uso e Política de Privacidade aceita na tela (theme.legal.termsVersion). */
  @IsOptional()
  @IsString()
  acceptedTermsVersion?: string;
}
