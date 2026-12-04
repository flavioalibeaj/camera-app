import { Pipe, PipeTransform } from '@angular/core';
import { formatDuration } from '../../core/utils/format.util';

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatDuration(value);
  }
}
